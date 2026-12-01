/**
 * Núcleo HTTP do serviço de licença (RFC-018). Web Standards (Request/Response), igual ao server/pair:
 * roda no Node (license-server.mjs) e, depois, no Cloudflare Workers com D1.
 *
 * Do app chegam só deviceKey (hash), platform e o domínio da lista (G3); qualquer outro campo é ignorado.
 * Todos os horários vêm de now() do servidor (G4).
 */
import { generateCode, createLimiter, readJsonBody, networkKey, blockKey, SECURITY_HEADERS, CORS_HEADERS, CODE_ALPHABET, PAGE_CSP } from '../pair/pair-core.mjs'
import { DAY_MS, TRIAL_MS, accessFor, cycleFor, normalizeHost, licenseSignedText, validNonce } from './license-rules.mjs'
import { createSigner } from './license-sign.mjs'
import { createRokuPay, applyRokuPay, createRsaSigner, validTransactionId } from './license-roku.mjs'
import { findDevice, insertDevice, activationEndsAt, partnerForHost, upsertEntry, hitLimit } from './license-db.mjs'
import { createAlerts } from './license-alerts.mjs'
import { createAdminRoutes } from './license-admin.mjs'
import { createApiRoutes } from './license-api.mjs'
import { createInboxRoutes, validPub } from './license-inbox.mjs'
import { createCheckoutRoutes, WEBHOOK_PATH } from './license-checkout.mjs'
import { createCustomerRoutes } from './license-customer.mjs'
import { createReportRoutes } from './license-reports.mjs'
import { DEVICE_ANNUAL_PRICE, MIN_CREDITS, CREDIT_TIERS } from './pricing.mjs'

export const DEVICE_CODE_LENGTH = 8
export const MAX_BODY_BYTES = 4096
export const PLATFORMS = ['android', 'tizen', 'webos', 'roku', 'desktop', 'web']
// Aparelhos novos por dia (contra criar aparelhos falsos para inflar os ativos de um parceiro, RFC-018):
// - newDevicesPerDay (/64), newDevicesPerIPv4Day e newDevicesPerIPv6BlockDay (/48): limite NORMAL da rede. Acima dele o
//   aparelho nasce igual (teste, app), só marcado com bulk_at e fora da contagem de ativos de parceiro: CGNAT de provedor
//   grande e hotel instalando centenas de TVs numa rede não são barrados.
// - newDevicesHardPerNetworkDay: aí sim 429 (IPv4 ou /48 inteiro), para ninguém encher o banco a partir de uma rede só.
// - newDevicesGlobalPerDay: teto do serviço todo, contado à parte para os normais e para os marcados; assim uma rede
//   abusando esgota só o balde dos marcados e não trava o teste de todo aparelho novo do dia (auditoria 2026-11-11,
//   item 3). No Worker os tetos vêm de variáveis (LICENSE_NEW_DEVICES_*); o cron avisa ao passar de 80%.
export const LIMITS = {
  hello: 30,
  access: 60,
  entry: 60,
  newDevicesPerDay: 20,
  newDevicesPerIPv4Day: 300,
  newDevicesPerIPv6BlockDay: 300,
  newDevicesHardPerNetworkDay: 5000,
  newDevicesGlobalPerDay: 20000,
}
const tooMany = (message) => Object.assign(new Error(message), { status: 429 })
const DEVICE_KEY = /^[A-Za-z0-9_-]{16,128}$/
// Painéis de terceiros chamam a API pelo navegador (RFC-019): a chave vai em Authorization e a operação em Idempotency-Key.
const LICENSE_CORS = { ...CORS_HEADERS, 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key' }
/** Cabeçalhos de toda resposta do serviço de licença (RFC-025 §6); o pulse-pair segue com os seus. */
export const LICENSE_HEADERS = {
  ...SECURITY_HEADERS,
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=()',
}
/** CSP das páginas do site e dos painéis: a fechada do pareamento + imagens do próprio site (favicon). */
export const SITE_CSP = `${PAGE_CSP}; img-src 'self'`
/** Páginas HTML: além dos de cima, isola a janela de quem abriu o site. */
export const PAGE_HEADERS = { ...LICENSE_HEADERS, 'Cross-Origin-Opener-Policy': 'same-origin' }
// R2 da Cloudflare (bucket pulse-downloads), não o release do GitHub: o repositório pode ficar privado. O CI sobe o APK.
export const APK_URL = 'https://downloads.pulseplayer.com.br/pulse-player.apk'
const PLANS_ROUTE =new RegExp(`^/a/([${CODE_ALPHABET}]{${DEVICE_CODE_LENGTH}})$`)

export function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...LICENSE_HEADERS, ...LICENSE_CORS, ...extra },
  })
}

/** Mesma resposta sem CORS: o painel do dono é da mesma origem e outros sites não devem lê-lo (RFC-025 §5). */
export function privateJson(status, body, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...LICENSE_HEADERS, ...extra },
  })
}

const fail = (status, error, extra) => json(status, { error }, extra)

/**
 * `mp`: cliente do Mercado Pago (mp-client.mjs); null = pagamento desligado (sem MP_ACCESS_TOKEN).
 * `mpWebhookSecret`: assinatura secreta do webhook (MP_WEBHOOK_SECRET); vazio = webhook desligado.
 * `mpPublicKey`: chave pública do Mercado Pago (MP_PUBLIC_KEY), entregue à tela /pagar em /v1/mp-config.
 * `signingKey`: chave privada (JWK) que assina /v1/access (LICENSE_SIGNING_KEY); vazio = respostas sem assinatura.
 * `rokuApiKey`: chave de parceiro da Roku (ROKU_API_KEY) para conferir o Roku Pay; vazio = Roku sem Roku Pay.
 * `rsaKey`: chave privada RSA (JWK, LICENSE_RSA_KEY) da assinatura que a Roku confere (sigRsa); vazio = sem sigRsa.
 * `rokuFetch`: fetch da API da Roku (injetável nos testes).
 */
export function createLicenseHandler({ db, now = Date.now, adminToken = '', reportToken = '', contactUrl = '', playUrl = '', limits = LIMITS, mp = null, mpWebhookSecret = '', mpPublicKey = '', signingKey = '', rokuApiKey = '', rsaKey = '', rokuFetch = undefined, alert = createAlerts({ db, now }) } = {}) {
  const limiter = createLimiter(now)
  const sign = createSigner(signingKey)
  const rokuPay = createRokuPay({ apiKey: rokuApiKey, fetchImpl: rokuFetch, now })
  const signRsa = createRsaSigner(rsaKey)
  const handleCheckout = createCheckoutRoutes({ db, now, json, limiter, mp, webhookSecret: mpWebhookSecret, alert })
  const handleAdmin = createAdminRoutes({ db, now, adminToken, json: privateJson, checkout: handleCheckout })
  const handleApi = createApiRoutes({ db, now, json, limiter, checkout: handleCheckout })
  const handleInbox = createInboxRoutes({ db, now, json, limiter })
  const handleCustomer = createCustomerRoutes({ db, now, json, limiter, checkout: handleCheckout })
  const handleReports = createReportRoutes({ db, now, json: privateJson, reportToken })

  /**
   * Limites de aparelho novo (ver LIMITS), no banco: valem para o serviço todo e sobrevivem a reinícios.
   * Devolve true se a rede passou do limite normal do dia (o aparelho nasce marcado); 429 nos tetos duros.
   */
  async function newDeviceGate(ip) {
    const at = now()
    const day = (bucket, key, limit) => hitLimit(db, { bucket, key, limit, windowMs: DAY_MS, now: at })
    const v6 = ip.endsWith('::/64')
    const network = v6 ? blockKey(ip) : ip
    if (await day('deviceHard', network, limits.newDevicesHardPerNetworkDay)) {
      await alert('device-hard', '[licença] uma rede passou do teto duro de aparelhos novos do dia e está recebendo 429: provável abuso.', DAY_MS)
      throw tooMany('Muitos aparelhos novos desta rede hoje.')
    }
    const bulk =
      (await day('device', ip, v6 ? limits.newDevicesPerDay : limits.newDevicesPerIPv4Day)) > 0 ||
      (v6 && (await day('deviceBlock', network, limits.newDevicesPerIPv6BlockDay)) > 0)
    if (bulk) {
      await alert('device-bulk', '[licença] uma rede passou do limite normal de aparelhos novos hoje (provedor com CGNAT, hotel ou abuso). Os aparelhos funcionam, mas não contam nos ativos de parceiro.', DAY_MS)
    }
    if (await day(bulk ? 'deviceAllBulk' : 'deviceAll', '*', limits.newDevicesGlobalPerDay)) {
      const which = bulk ? ' (redes acima do limite)' : ''
      await alert(`device-all${bulk ? '-bulk' : ''}`, `[licença] teto diário de aparelhos novos${which} atingido: aparelhos novos estão recebendo 429. Se é crescimento real, suba LICENSE_NEW_DEVICES_PER_DAY.`, 3600 * 1000)
      throw tooMany('Muitos aparelhos novos hoje. Tente de novo mais tarde.')
    }
    return bulk
  }

  /** Aparelho da chave; cria com 7 dias de teste na primeira vez (reinstalar acha o mesmo). */
  async function ensureDevice(deviceKey, platform, ip) {
    let bulk = false
    for (let attempt = 0; attempt < 5; attempt++) {
      const found = await findDevice(db, deviceKey)
      if (found) {
        // Último acesso para a guarda de 24 meses; uma gravação por dia no máximo (o D1 cobra por escrita).
        const at = now()
        if (!found.last_seen_at || found.last_seen_at < at - DAY_MS) await db.prepare('UPDATE devices SET last_seen_at = ? WHERE device_key = ?').bind(at, deviceKey).run()
        return found
      }
      if (attempt === 0) bulk = await newDeviceGate(ip)
      const at = now()
      const code = generateCode(null, DEVICE_CODE_LENGTH)
      await insertDevice(db, { deviceKey, code, platform, now: at, trialEndsAt: at + TRIAL_MS, bulkAt: bulk ? at : null })
    }
    throw new Error('não foi possível criar o aparelho')
  }

  async function deviceState(body, ip) {
    const device = await ensureDevice(body.deviceKey, PLATFORMS.includes(body.platform) ? body.platform : 'web', ip)
    // RFC-021: a TV publica a chave da caixa de entrada; o site cifra a lista para ela.
    if (validPub(body.pub) && body.pub !== device.inbox_pub) {
      await db.prepare('UPDATE devices SET inbox_pub = ? WHERE device_key = ?').bind(body.pub, device.device_key).run()
    }
    return { device, activationEnd: await activationEndsAt(db, device.device_key) }
  }

  /** Parceiro ativo, já começado, do domínio da lista (null se não houver). */
  async function partnerOf(host, at) {
    const name = normalizeHost(host)
    const partner = name ? await partnerForHost(db, name) : null
    if (!partner || !partner.active) return null
    const cycle = cycleFor(partner.started_on, at)
    return cycle ? { id: partner.id, cycle } : null
  }

  async function access(body, ip) {
    const at = now()
    const { device, activationEnd } = await deviceState(body, ip)
    const partner = await partnerOf(body.host, at)
    const result = accessFor({ trialEndsAt: device.trial_ends_at, activationEndsAt: activationEnd, isPartner: !!partner, now: at, blockedAt: device.blocked_at })
    return { at, device, activationEnd, partner, access: result }
  }

  function publicState({ device, activationEnd }, at) {
    return { code: device.code, trialEndsAt: device.trial_ends_at, activationEndsAt: activationEnd, serverTime: at }
  }

  const routes = {
    '/v1/hello': async (body, ip) => {
      const state = await deviceState(body, ip)
      return json(200, publicState(state, now()))
    },
    '/v1/access': async (body, ip) => {
      let result = await access(body, ip)
      // Roku: a compra do Roku Pay vira (ou deixa de ser) uma ativação deste aparelho; rede fora mantém o estado.
      const transactionId = body.platform === 'roku' && rokuPay ? validTransactionId(body.transactionId) : ''
      if (transactionId) {
        const outcome = await applyRokuPay(db, { deviceKey: result.device.device_key, transactionId, result: await rokuPay(transactionId), now: now() })
        if (outcome === 'activated' || outcome === 'revoked') result = await access(body, ip)
      }
      const reply = { access: result.access, ...publicState(result, result.at) }
      const text = licenseSignedText({ ...reply, deviceKey: body.deviceKey, host: normalizeHost(body.host) || '', nonce: validNonce(body.nonce) })
      const extra = {}
      if (sign) extra.sig = await sign(text)
      if (body.platform === 'roku' && signRsa) extra.sigRsa = await signRsa(text)
      return json(200, { ...reply, ...extra })
    },
    '/v1/entry': async (body, ip) => {
      const result = await access(body, ip)
      // Aparelho de rede acima do limite do dia (bulk_at) não conta: é por onde se inflariam os ativos de um parceiro.
      if (result.access !== 'partner' || result.device.bulk_at) return json(200, { recorded: false })
      await upsertEntry(db, {
        deviceKey: result.device.device_key,
        partnerId: result.partner.id,
        cycleStart: result.partner.cycle.start,
        at: result.at,
      })
      return json(200, { recorded: true })
    },
  }

  async function handle(request, rawIp = '') {
    const ip = networkKey(rawIp)
    const url = new URL(request.url)
    if (url.pathname.startsWith('/admin/api/')) {
      return request.method === 'OPTIONS' ? new Response(null, { status: 404, headers: LICENSE_HEADERS }) : handleAdmin(request, url, ip)
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...LICENSE_CORS } })
    if (url.pathname.startsWith('/api/v1/reports/')) return handleReports(request, url, ip)
    if (url.pathname.startsWith('/api/v1/')) return handleApi(request, url, ip)
    if (url.pathname.startsWith('/v1/inbox')) return handleInbox(request, url, ip)
    const customer = await handleCustomer(request, url, ip)
    if (customer) return customer
    if (url.pathname === '/v1/checkout' || url.pathname.startsWith('/v1/checkout/') || url.pathname === WEBHOOK_PATH) {
      return handleCheckout(request, url, ip)
    }
    // Endereço curto para o app Downloader da TV: digitar <site>/apk em vez do link do GitHub (que mostrava o
    // nome do usuário do GitHub na tela). Leva ao APK assinado da release fixa.
    if (request.method === 'GET' && url.pathname === '/apk') {
      return new Response(null, { status: 302, headers: { ...LICENSE_HEADERS, Location: APK_URL, 'Cache-Control': 'no-store' } })
    }
    // RFC-021: o QR da tela de ativação abre a aba Assinar do site com o código preenchido.
    const plans = request.method === 'GET' && url.pathname.match(PLANS_ROUTE)
    if (plans) return new Response(null, { status: 302, headers: { ...LICENSE_HEADERS, Location: `/assinar?codigo=${plans[1]}` } })
    if (request.method === 'GET' && url.pathname === '/v1/site-config') {
      return json(200, { payments: !!mp, contactUrl, playUrl, devicePriceCents: DEVICE_ANNUAL_PRICE, minCredits: MIN_CREDITS, creditTiers: CREDIT_TIERS })
    }
    // RFC-020: chave pública do cartão só para a tela /pagar; sem ela o cartão fica indisponível (o Pix continua).
    if (request.method === 'GET' && url.pathname === '/v1/mp-config') {
      const noStore = { 'Cache-Control': 'no-store, max-age=0' }
      if (!mpPublicKey) return json(503, { error: 'Pagamento com cartão indisponível: defina MP_PUBLIC_KEY no servidor.' }, noStore)
      return json(200, { publicKey: mpPublicKey }, noStore)
    }
    const route = request.method === 'POST' && routes[url.pathname]
    if (!route) return fail(404, 'Não encontrado.')
    const bucket = url.pathname.slice(4)
    const wait = limiter.retryAfter(bucket, ip, limits[bucket])
    if (wait) return fail(429, 'Muitas tentativas. Aguarde um pouco.', { 'Retry-After': String(wait) })
    limiter.add(bucket, ip)

    let body
    try {
      body = await readJsonBody(request, MAX_BODY_BYTES)
    } catch (err) {
      return fail(err.status || 400, err.message)
    }
    if (typeof body.deviceKey !== 'string' || !DEVICE_KEY.test(body.deviceKey)) return fail(400, 'Aparelho inválido.')
    try {
      return await route(body, ip)
    } catch (err) {
      if (err.status) return fail(err.status, err.message)
      throw err
    }
  }

  // O servidor chama de tempos em tempos (como o pareamento): sem isso os contadores por IP só crescem.
  handle.sweep = () => {
    limiter.sweep()
  }
  handle.recheckRefunds = () => handleCheckout.recheckRefunds()
  handle.warnStuckOrders = () => handleCheckout.warnStuckOrders()
  /** Cron: avisa quando o dia passou de 80% do teto geral de aparelhos novos (antes de começar a dar 429). */
  handle.checkDeviceCap = async () => {
    const row = await db.prepare("SELECT window_start, count FROM rate_limits WHERE bucket = 'deviceAll' AND key = '*'").first()
    if (!row || now() - row.window_start >= DAY_MS || row.count < limits.newDevicesGlobalPerDay * 0.8) return
    await alert('device-all-80', `[licença] ${row.count} aparelhos novos desde o início da janela de 24 h: passou de 80% do teto diário (${limits.newDevicesGlobalPerDay}). Se é crescimento real, suba LICENSE_NEW_DEVICES_PER_DAY.`, DAY_MS)
  }
  handle.alert = alert
  return handle
}
