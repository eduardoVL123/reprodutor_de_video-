/**
 * Cliente da API Xtream Codes (genérico, sem nenhum endereço pré-configurado).
 *
 * REGRA DE OURO (RFC-007): com usuário e senha preenchidos NUNCA fazemos fetch na
 * raiz "/" do servidor — vamos direto em `/player_api.php`. Servidores reais
 * redirecionam a raiz para páginas bloqueadas/HTTPS inválidos e isso quebrava o login.
 *
 * Redirecionamentos (301/302/307/308): `fetch` com `redirect: 'follow'` os segue
 * automaticamente. O host final (via `X-Final-Url` do proxy ou `response.url`) é
 * guardado como `resolvedUrl` para que as próximas chamadas não paguem o salto extra.
 *
 * CORS:
 *  - APK Android TV: o `MainActivity` intercepta estas chamadas e as refaz pelo HttpURLConnection
 *    nativo (sem CORS). O plugin CapacitorHttp está desligado (capacitor.config.json).
 *  - PC (vite em localhost): `smartFetch` refaz a chamada via `/__proxy__`.
 *  - Tizen/webOS empacotados: o WebView não aplica CORS do mesmo modo.
 *
 * Erros: toda falha vira um `XtreamError` com `code`, `userMessage` (português,
 * para o usuário) e `technicalDetail` (diagnóstico, SEMPRE com a senha mascarada).
 */

import { durationLabel } from '@/utils/formatTime'
import { ERROR_CODES, XtreamError, describeUrl } from '@/services/xtreamErrors'
import { DEFAULT_TIMEOUT_MS, PLAYLIST_TIMEOUT_MS, smartFetch, readText, readJson } from '@/services/xtreamTransport'

export { GENERIC_CONNECTION_ERROR, UNEXPECTED_ERROR, MISSING_CREDENTIALS_ERROR, ERROR_CODES, XtreamError, describeError } from '@/services/xtreamErrors'
export { DEFAULT_TIMEOUT_MS, PLAYLIST_TIMEOUT_MS, smartFetch } from '@/services/xtreamTransport'

/**
 * Normaliza o que o usuário digitou no campo DNS.
 *  - aceita domínios curtos sem protocolo ("dominio.xyz" => "http://dominio.xyz")
 *  - remove espaços, query, hash, barra final e "/player_api.php" / "/get.php"
 *  - preserva sub-caminhos (ex.: painéis atrás de "/painel")
 * @returns {string} base sem barra final, ex.: "http://dominio.xyz:8080"
 */
export function normalizeBaseUrl(input) {
  const raw = String(input == null ? '' : input).trim()
  if (!raw) throw new XtreamError(ERROR_CODES.INVALID_URL_ERROR, 'DNS vazio')

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`

  let url
  try {
    url = new URL(withScheme)
  } catch (_) {
    throw new XtreamError(ERROR_CODES.INVALID_URL_ERROR, `URL malformada: ${raw}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new XtreamError(ERROR_CODES.INVALID_URL_ERROR, `Protocolo não suportado: ${url.protocol}`)
  }
  if (!url.hostname) throw new XtreamError(ERROR_CODES.INVALID_URL_ERROR, 'Host ausente')

  const path = url.pathname.replace(/\/(player_api|get|panel_api)\.php$/i, '').replace(/\/+$/, '')

  return `${url.origin}${path}`
}

/** Monta `<base>/player_api.php?username=..&password=..[&action=..]`. */
export function buildApiUrl(baseUrl, { username, password, action, params } = {}) {
  const query = [
    ['username', username],
    ['password', password],
  ]
  if (action) query.push(['action', action])
  if (params) Object.keys(params).forEach((k) => query.push([k, params[k]]))

  const qs = query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
  return `${baseUrl}/player_api.php?${qs}`
}

function baseFromFinalUrl(finalUrl, requestedBase) {
  if (!finalUrl) return null
  try {
    const resolved = normalizeBaseUrl(String(finalUrl).split('?')[0])
    if (resolved === requestedBase) return null
    // Se o requestedBase era http:// e o finalUrl apenas trocou o protocolo para https:// no mesmo host/porta,
    // preserva http:// como prioridade (RFC-008: muitos painéis Xtream falham ao baixar catálogo em HTTPS).
    if (/^http:\/\//i.test(requestedBase) && /^https:\/\//i.test(resolved)) {
      const httpResolved = resolved.replace(/^https:\/\//i, 'http://')
      if (httpResolved === requestedBase) {
        return null
      }
    }
    return resolved
  } catch (_) {
    return null
  }
}

/**
 * Falha de transporte (rede/TLS) em vez de uma resposta do servidor. Um 5xx de verdade (painel sobrecarregado) não
 * conta: repetir em http mandaria usuário e senha sem cifra. O 502 do motor nativo já chega como erro de rede.
 */
function isTransportFailure(err) {
  if (!err) return false
  if (err.code === ERROR_CODES.CORS_OR_NETWORK_ERROR) return true
  // https que nem responde (porta 443 fechada em silêncio, visto em ystarte.top em 2026-11-10): o painel só existe
  // em http. Sem isto, a lista que abre em qualquer outro app dava "servidor demorou mais de 15s".
  if (err.code === ERROR_CODES.TIMEOUT_ERROR) return true
  // 525/526 do Cloudflare: o servidor de origem não tem TLS (ou o certificado é inválido); é o https que não existe,
  // como um certificado quebrado, e não um painel sobrecarregado.
  return err.code === ERROR_CODES.HTTP_ERROR && (err.status === 525 || err.status === 526)
}

const CLOUDFLARE_RETRY_MS = 1500

/** 520–524: erro entre a Cloudflare e o servidor do provedor, quase sempre passageiro (painel instável). */
function isCloudflareHiccup(err) {
  return !!err && err.code === ERROR_CODES.HTTP_ERROR && err.status >= 520 && err.status <= 524
}

/**
 * Requisição genérica ao `player_api.php`.
 * @returns {Promise<{ data: any, resolvedUrl: string|null, downgraded?: boolean }>} `resolvedUrl` só vem
 *          preenchido quando houve redirecionamento para outro host/caminho; `downgraded` quando
 *          o https falhou e a chamada (com usuário e senha na URL) foi refeita em http.
 */
export async function apiRequest(baseUrl, credentials, { action, params, timeoutMs } = {}) {
  const limitMs = timeoutMs || DEFAULT_TIMEOUT_MS
  const execute = async (targetBase) => {
    const url = buildApiUrl(targetBase, { ...(credentials || {}), action, params })
    const { res, finalUrl } = await smartFetch(url, { timeoutMs: limitMs })
    const data = await readJson(res, url, limitMs)
    return { data, resolvedUrl: baseFromFinalUrl(finalUrl, targetBase) }
  }

  try {
    try {
      return await execute(baseUrl)
    } catch (err) {
      // 520–524: a Cloudflare não alcançou o servidor do provedor naquele instante; segundos depois costuma responder.
      if (!isCloudflareHiccup(err)) throw err
      await new Promise((resolve) => setTimeout(resolve, CLOUDFLARE_RETRY_MS))
      return await execute(baseUrl)
    }
  } catch (err) {
    // Painéis com https quebrado (certificado inválido, redirecionamento) funcionam em http:// (RFC-008).
    // Só rebaixa quando o https nem chegou a responder: um erro HTTP 4xx (ex.: credenciais recusadas)
    // não pode reenviar usuário e senha em texto puro.
    if (/^https:\/\//i.test(baseUrl) && isTransportFailure(err)) {
      const httpBase = baseUrl.replace(/^https:\/\//i, 'http://')
      try {
        console.warn(`[xtream] Chamada em ${baseUrl} (action=${action || 'auth'}) falhou (${err.message}). Tentando fallback em http://...`)
        const result = await execute(httpBase)
        // A base http vira o endereço da lista: sem isto a sessão ficava em https e os vídeos (montados a partir dela)
        // iam para o https quebrado, com a lista abrindo e nada tocando.
        return { ...result, resolvedUrl: result.resolvedUrl || httpBase, downgraded: true }
      } catch (_) {
        // Se ambos falharem, propaga o erro original
        throw err
      }
    }
    throw err
  }
}

/**
 * Busca detalhes, temporadas e episódios de uma série no Xtream Codes.
 * @param {{ apiBase: string, credentials: { username: string, password: string }, seriesId: string|number, timeoutMs?: number }} params
 */
export async function fetchSeriesInfo({ apiBase, credentials, seriesId, timeoutMs }) {
  if (!apiBase || !credentials || seriesId === undefined || seriesId === null) {
    throw new XtreamError(ERROR_CODES.NO_SESSION, 'Parâmetros insuficientes para buscar informações da série')
  }
  const { data } = await apiRequest(apiBase, credentials, {
    action: 'get_series_info',
    params: { series_id: seriesId },
    timeoutMs: timeoutMs || DEFAULT_TIMEOUT_MS,
  })
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new XtreamError(ERROR_CODES.INVALID_FORMAT_ERROR, {
      ...describeUrl(buildApiUrl(apiBase, { action: 'get_series_info' })),
      raw: `get_series_info retornou ${Array.isArray(data) ? 'uma lista vazia' : typeof data}`,
    })
  }
  return data
}

const DEFAULT_VOD_PLOT = 'Sem sinopse disponível.'

/** Converte segundos para "2h 14min" / "48min" ('' se inválido). */
function formatDurationSecs(totalSecs) {
  const secs = Number(totalSecs) || 0
  if (secs <= 0) return ''
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  return h > 0 ? `${h}h ${m}min` : `${m}min`
}

const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/**
 * Normaliza `data.info` / `data.movie_data` (get_vod_info ou get_series_info) para a
 * tela de detalhes. Com `data` nulo, devolve só os dados básicos do próprio item.
 */
export function normalizeVodInfo(data, item) {
  const base = item || {}
  const info = asObject(data && data.info)
  const movie = asObject(data && data.movie_data)
  const backdrop = Array.isArray(info.backdrop_path) ? info.backdrop_path[0] : info.backdrop_path
  const cover = base.stream_icon || base.cover || ''
  return {
    name: movie.name || info.name || base.name || '',
    plot: info.plot || info.description || info.overview || base.plot || DEFAULT_VOD_PLOT,
    backdrop: backdrop || info.movie_image || info.cover_big || info.cover || cover,
    poster: info.movie_image || info.cover_big || info.cover || cover,
    rating: info.rating || base.rating || '',
    year: String(info.releasedate || info.releaseDate || '').slice(0, 4),
    duration: durationLabel(info.duration) || formatDurationSecs(info.duration_secs),
    genre: info.genre || base.genre || '',
    cast: info.cast || info.actors || '',
    director: info.director || '',
    container_extension: movie.container_extension || base.container_extension || 'mp4',
  }
}

/**
 * Metadados de um filme (sinopse, elenco, direção...). Nunca rejeita: listas M3U
 * (`directUrl`), servidores sem `get_vod_info` ou falhas de rede devolvem os dados
 * básicos do próprio `item`.
 * @param {{ apiBase: string, credentials: { username: string, password: string }, vodId: string|number, item: object, timeoutMs?: number }} params
 */
export async function fetchVodInfo({ apiBase, credentials, vodId, item, timeoutMs }) {
  const basic = normalizeVodInfo(null, item)
  const hasSession = apiBase && credentials && credentials.username && credentials.password
  if (!hasSession || vodId === undefined || vodId === null || (item && item.directUrl)) return basic

  try {
    const { data } = await apiRequest(apiBase, credentials, {
      action: 'get_vod_info',
      params: { vod_id: vodId },
      timeoutMs: timeoutMs || DEFAULT_TIMEOUT_MS,
    })
    if (!data || typeof data !== 'object' || Array.isArray(data)) return basic
    return normalizeVodInfo(data, item)
  } catch (err) {
    console.warn('[xtream] get_vod_info indisponível; usando dados básicos do item:', (err && err.technicalDetail) || err)
    return basic
  }
}

/** Variante http://host:8080 usada quando o host padrão falha (redirect HTTPS com SSL inválido). */
function port8080Variant(baseUrl) {
  try {
    const u = new URL(baseUrl)
    if (u.port) return null
    return `http://${u.hostname}:8080${u.pathname.replace(/\/+$/, '')}`
  } catch (_) {
    return null
  }
}

/**
 * Autentica no servidor. O Xtream Codes responde 200 mesmo com credenciais
 * erradas, sinalizando via `user_info.auth` (0/1) e `user_info.status`.
 * @returns {Promise<{baseUrl:string, resolvedUrl:string|null, userInfo:object, serverInfo:object, insecure:boolean}>}
 */
export async function authenticate({ dns, username, password, timeoutMs }) {
  const user = String(username == null ? '' : username).trim()
  const pass = String(password == null ? '' : password)
  if (!user || !pass) throw new XtreamError(ERROR_CODES.INVALID_INPUT, 'Preencha usuário e senha.')

  const baseUrl = normalizeBaseUrl(dns)
  const candidates = [baseUrl]
  const alt = port8080Variant(baseUrl)
  if (alt && alt !== baseUrl) candidates.push(alt)

  let result = null
  let usedBase = baseUrl
  let lastErr = null
  for (let i = 0; i < candidates.length; i++) {
    try {
      result = await apiRequest(candidates[i], { username: user, password: pass }, { timeoutMs })
      usedBase = candidates[i]
      break
    } catch (err) {
      lastErr = err
      const retryable = err && err.code === ERROR_CODES.CORS_OR_NETWORK_ERROR
      if (!retryable || i === candidates.length - 1) throw err
      console.warn('[xtream] Host padrão falhou, tentando porta 8080:', err.technicalDetail)
    }
  }
  if (!result) throw lastErr || new XtreamError(ERROR_CODES.CORS_OR_NETWORK_ERROR, 'Sem resposta')

  const data = result.data
  const where = describeUrl(buildApiUrl(usedBase, {}))
  const isEmpty =
    data === null ||
    data === false ||
    (Array.isArray(data) && data.length === 0) ||
    (typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === 0)
  if (isEmpty) {
    throw new XtreamError(ERROR_CODES.AUTH_INVALID_CREDENTIALS, { ...where, raw: 'player_api.php respondeu vazio' })
  }

  const info = data && data.user_info
  if (!info || typeof info !== 'object') {
    throw new XtreamError(ERROR_CODES.INVALID_FORMAT_ERROR, { ...where, raw: 'JSON sem o campo "user_info"' })
  }
  if (String(info.auth) !== '1') {
    throw new XtreamError(ERROR_CODES.AUTH_INVALID_CREDENTIALS, { ...where, raw: `user_info.auth=${info.auth}` })
  }
  const rawStatus = info.status ? String(info.status) : 'Active'
  if (rawStatus.toLowerCase() !== 'active') {
    throw new XtreamError(ERROR_CODES.AUTH_ACCOUNT_EXPIRED, {
      ...where,
      accountStatus: rawStatus,
      raw: `user_info.status=${rawStatus} exp_date=${info.exp_date || '-'}`,
    })
  }

  const resolvedUrl = result.resolvedUrl || (usedBase !== baseUrl ? usedBase : null)
  return {
    baseUrl,
    resolvedUrl,
    userInfo: info,
    serverInfo: (data && data.server_info) || {},
    // Senha trafegando sem TLS: digitou http, redirecionou para http ou o https falhou e caiu para http.
    insecure: Boolean(result.downgraded) || /^http:\/\//i.test(resolvedUrl || usedBase),
  }
}

/** Baixa uma playlist #EXTM3U (com proxy/CORS tratado) e valida o cabeçalho. */
export async function fetchM3uText(url, { timeoutMs = PLAYLIST_TIMEOUT_MS } = {}) {
  const { res, finalUrl } = await smartFetch(url, { timeoutMs, accept: '*/*' })
  const where = describeUrl(url)
  if (!res.ok) {
    throw new XtreamError(ERROR_CODES.HTTP_ERROR, {
      ...where,
      status: res.status,
      statusText: res.statusText,
      raw: `HTTP ${res.status} ao baixar a playlist`,
    })
  }
  const text = await readText(res, timeoutMs, where)
  if (!text || text.replace(/^\uFEFF/, '').trim().indexOf('#EXTM3U') !== 0) {
    const snippet = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    throw new XtreamError(ERROR_CODES.INVALID_FORMAT_ERROR, {
      ...where,
      raw: `Cabeçalho #EXTM3U ausente. Início: "${snippet || '(vazio)'}"`,
    })
  }
  return { text, finalUrl }
}

function credsFromUrl(urlString) {
  try {
    const u = new URL(urlString)
    const qUser = u.searchParams.get('username')
    const qPass = u.searchParams.get('password')
    return qUser && qPass ? { username: qUser, password: qPass } : null
  } catch (_) {
    return null
  }
}

/**
 * Resolvedor de entrada (Link Curto / URL Xtream / Playlist M3U):
 *  - Com usuário e senha (e URL que não seja playlist): NÃO faz nenhum fetch aqui;
 *    o `authenticate` chama `/player_api.php` diretamente.
 *  - URL com `?username=&password=` embutidos: extrai as credenciais sem fetch.
 *  - Link curto de 1 campo, `.m3u`, `.m3u8` ou `get.php`: baixa seguindo
 *    redirecionamentos e detecta credenciais na URL final ou uma lista #EXTM3U.
 * @returns {Promise<{ mode: 'xtream'|'m3u', resolvedUrl: string, baseUrl: string, username?: string, password?: string, m3uText?: string }>}
 */
export async function resolveShortInput({ dns, username = '', password = '', timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const raw = String(dns == null ? '' : dns).trim()
  if (!raw) throw new XtreamError(ERROR_CODES.INVALID_INPUT, 'Informe o Link Curto ou URL do Servidor.')

  const user = String(username == null ? '' : username).trim()
  const pass = String(password == null ? '' : password)

  const hasProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
  let targetUrl = hasProtocol ? raw : `http://${raw}`

  let parsed
  try {
    parsed = new URL(targetUrl)
  } catch (_) {
    throw new XtreamError(ERROR_CODES.INVALID_URL_ERROR, `URL malformada: ${raw}`)
  }

  // 1. Credenciais embutidas na própria URL (ex.: get.php?username=..&password=..)
  const embedded = credsFromUrl(targetUrl)
  if (embedded) {
    const base = normalizeBaseUrl(targetUrl)
    return { mode: 'xtream', resolvedUrl: base, baseUrl: base, ...embedded }
  }

  const isPlaylistUrl = /\.(m3u8?)$/i.test(parsed.pathname) || /\/get\.php$/i.test(parsed.pathname)

  // 2. REGRA DE OURO: usuário + senha => direto no player_api.php, sem tocar na raiz.
  if (user && pass && !isPlaylistUrl) {
    const base = normalizeBaseUrl(targetUrl)
    return { mode: 'xtream', resolvedUrl: base, baseUrl: base, username: user, password: pass }
  }

  // 3. Link curto / playlist: baixa seguindo redirecionamentos.
  let fetched
  try {
    fetched = await smartFetch(targetUrl, { timeoutMs: Math.max(timeoutMs, PLAYLIST_TIMEOUT_MS), accept: '*/*' })
  } catch (err) {
    if (hasProtocol || !(err instanceof XtreamError) || err.code !== ERROR_CODES.CORS_OR_NETWORK_ERROR) throw err
    const httpsUrl = `https://${raw}`
    fetched = await smartFetch(httpsUrl, { timeoutMs: Math.max(timeoutMs, PLAYLIST_TIMEOUT_MS), accept: '*/*' })
    targetUrl = httpsUrl
  }

  const { res, finalUrl } = fetched

  // 3a. Credenciais na URL final pós-redirect
  const finalCreds = credsFromUrl(finalUrl)
  if (finalCreds) {
    return {
      mode: 'xtream',
      resolvedUrl: normalizeBaseUrl(finalUrl),
      baseUrl: normalizeBaseUrl(targetUrl),
      ...finalCreds,
    }
  }

  if (!res.ok) {
    throw new XtreamError(ERROR_CODES.HTTP_ERROR, {
      ...describeUrl(finalUrl),
      status: res.status,
      statusText: res.statusText,
      raw: `HTTP ${res.status} ao resolver o link`,
    })
  }

  // 3b. Lista #EXTM3U pura
  let text = ''
  let readError = null
  try {
    text = await readText(res, Math.max(timeoutMs, PLAYLIST_TIMEOUT_MS), describeUrl(finalUrl))
  } catch (err) {
    if (err instanceof XtreamError) throw err
    readError = err
  }
  if (text && text.replace(/^\uFEFF/, '').trim().indexOf('#EXTM3U') === 0) {
    return {
      mode: 'm3u',
      m3uText: text,
      resolvedUrl: finalUrl,
      baseUrl: targetUrl,
      username: user || 'M3U Playlist',
      password: pass || '',
    }
  }

  // 3c. Servidor Xtream (link curto) sem credenciais informadas
  if (!user || !pass) {
    if (readError) {
      // A conexão caiu no meio do download: não sabemos se era lista ou servidor, então não pedimos usuário e senha.
      throw new XtreamError(ERROR_CODES.CORS_OR_NETWORK_ERROR, {
        ...describeUrl(finalUrl),
        raw: `${readError.name || 'Error'}: ${readError.message || 'falha ao ler a resposta'}`,
      })
    }
    throw new XtreamError(ERROR_CODES.MISSING_CREDENTIALS, {
      ...describeUrl(finalUrl),
      raw: 'O link não contém credenciais nem uma lista #EXTM3U',
    })
  }

  return {
    mode: 'xtream',
    resolvedUrl: normalizeBaseUrl(finalUrl),
    baseUrl: normalizeBaseUrl(targetUrl),
    username: user,
    password: pass,
  }
}
