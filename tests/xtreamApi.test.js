import { describe, it, expect, vi, afterEach } from 'vitest'

const jsonResponse = (body, init) => new Response(JSON.stringify(body), init)

describe('xtreamApi — normalizeBaseUrl', () => {
  it('aceita domínio sem protocolo e remove player_api.php e barra final', async () => {
    const { normalizeBaseUrl } = await import('@/services/xtreamApi')

    expect(normalizeBaseUrl('servidor.com:8080/')).toBe('http://servidor.com:8080')
    expect(normalizeBaseUrl('https://servidor.com/painel/player_api.php?x=1')).toBe('https://servidor.com/painel')
  })

  it('rejeita protocolos que não sejam http/https', async () => {
    const { normalizeBaseUrl } = await import('@/services/xtreamApi')

    expect(() => normalizeBaseUrl('ftp://servidor.com')).toThrow()
    expect(() => normalizeBaseUrl('   ')).toThrow()
  })
})

describe('xtreamApi — apiRequest e fallback para http', () => {
  it('não rebaixa para http quando o servidor https respondeu com erro HTTP', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, { status: 401, statusText: 'Unauthorized' }))
    vi.stubGlobal('fetch', fetchMock)
    const { apiRequest } = await import('@/services/xtreamApi')

    await expect(apiRequest('https://srv.test', { username: 'u', password: 'p' })).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    })

    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.some((u) => u.startsWith('http://srv.test'))).toBe(false)
  })

  it('tenta http quando o https falha por rede/certificado', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).startsWith('http://srv.test')) return jsonResponse({ user_info: { auth: 1 } })
      throw new TypeError('Failed to fetch')
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { apiRequest } = await import('@/services/xtreamApi')

    const { data } = await apiRequest('https://srv.test', { username: 'u', password: 'p' })

    expect(data.user_info.auth).toBe(1)
  })
})

describe('xtreamApi — falha passageira da Cloudflare (520–524)', () => {
  afterEach(() => vi.useRealTimers())

  it('repete uma vez e segue quando a segunda dá certo (o usuário nem vê o erro)', async () => {
    vi.useFakeTimers()
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => (++calls === 1 ? jsonResponse({}, { status: 522 }) : jsonResponse({ user_info: { auth: 1 } }))))
    const { apiRequest } = await import('@/services/xtreamApi')

    const pending = apiRequest('http://srv.test', { username: 'u', password: 'p' })
    await vi.advanceTimersByTimeAsync(2000)
    const { data } = await pending

    expect(data.user_info.auth).toBe(1)
    expect(calls).toBe(2)
    vi.useRealTimers()
  })

  it('não repete erro que não é passageiro (500, 401) nem fica em laço (só 1 repetição)', async () => {
    vi.useFakeTimers()
    for (const [status, expected] of [[500, 1], [401, 1], [524, 2]]) {
      const fetchMock = vi.fn(async () => jsonResponse({}, { status }))
      vi.stubGlobal('fetch', fetchMock)
      const { apiRequest } = await import('@/services/xtreamApi')
      const pending = apiRequest('http://srv.test', { username: 'u', password: 'p' }).catch((e) => e)
      await vi.advanceTimersByTimeAsync(5000)
      expect(await pending).toMatchObject({ code: 'HTTP_ERROR' })
      expect(fetchMock).toHaveBeenCalledTimes(expected)
    }
    vi.useRealTimers()
  })
})

describe('xtreamErrors — mensagens', () => {
  it('tempo esgotado não culpa a internet do usuário', async () => {
    const { XtreamError, ERROR_CODES } = await import('@/services/xtreamErrors')
    const msg = new XtreamError(ERROR_CODES.TIMEOUT_ERROR, { timeoutSec: 15 }).message
    expect(msg).toBe('O servidor da sua lista não respondeu em 15s. Pode ser instabilidade do provedor; tente de novo em alguns minutos.')
  })
})

describe('xtreamApi — aviso de conexão sem criptografia', () => {
  const ok = () => jsonResponse({ user_info: { auth: 1, status: 'Active' }, server_info: {} })

  it('apiRequest avisa que rebaixou de https para http', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).startsWith('http://srv.test')) return ok()
      throw new TypeError('Failed to fetch')
    }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { apiRequest } = await import('@/services/xtreamApi')

    expect((await apiRequest('https://srv.test', { username: 'u', password: 'p' })).downgraded).toBe(true)
  })

  it('authenticate marca insecure quando caiu para http e quando o usuário digitou http', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).startsWith('http://srv.test')) return ok()
      throw new TypeError('Failed to fetch')
    }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { authenticate } = await import('@/services/xtreamApi')

    expect((await authenticate({ dns: 'https://srv.test', username: 'u', password: 'p' })).insecure).toBe(true)
    expect((await authenticate({ dns: 'http://srv.test', username: 'u', password: 'p' })).insecure).toBe(true)
  })

  it('authenticate não marca insecure quando o https funciona', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ok()))
    const { authenticate } = await import('@/services/xtreamApi')

    expect((await authenticate({ dns: 'https://srv.test', username: 'u', password: 'p' })).insecure).toBe(false)
  })
})

describe('xtreamApi — corpo da resposta que para de chegar', () => {
  const streamOf = (chunks, gapMs) =>
    new Response(
      new ReadableStream({
        async start(controller) {
          for (const chunk of chunks) {
            await new Promise((resolve) => setTimeout(resolve, gapMs))
            controller.enqueue(new TextEncoder().encode(chunk))
          }
          controller.close()
        },
      }),
    )

  it('apiRequest falha com tempo esgotado se o servidor manda os cabeçalhos e para', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ start() {} }))))
    const { apiRequest } = await import('@/services/xtreamApi')

    await expect(apiRequest('http://srv.test', { username: 'u', password: 'p' }, { timeoutMs: 50 })).rejects.toMatchObject({
      code: 'TIMEOUT_ERROR',
    })
  })

  it('fetchM3uText falha com tempo esgotado se a playlist para no meio', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ start() {} }))))
    const { fetchM3uText } = await import('@/services/xtreamApi')

    await expect(fetchM3uText('http://srv.test/lista.m3u', { timeoutMs: 50 })).rejects.toMatchObject({ code: 'TIMEOUT_ERROR' })
  })

  it('não corta um download lento que continua chegando', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => streamOf(['{"user_', 'info":{', '"auth":1}}'], 30)))
    const { apiRequest } = await import('@/services/xtreamApi')

    const { data } = await apiRequest('http://srv.test', { username: 'u', password: 'p' }, { timeoutMs: 50 })

    expect(data.user_info.auth).toBe(1)
  })
})

describe('xtreamApi — falhas no corpo da resposta', () => {
  it('WebView sem leitura em partes: o corpo que nunca chega também tem tempo esgotado', async () => {
    const res = new Response('x')
    Object.defineProperty(res, 'body', { value: null })
    res.text = () => new Promise(() => {})
    vi.stubGlobal('fetch', vi.fn(async () => res))
    const { fetchM3uText } = await import('@/services/xtreamApi')

    await expect(fetchM3uText('http://srv.test/lista.m3u', { timeoutMs: 50 })).rejects.toMatchObject({ code: 'TIMEOUT_ERROR' })
  })

  it('link curto: queda no meio do download não vira "faltam usuário e senha"', async () => {
    const broken = new Response(new ReadableStream({ start(c) { c.error(new TypeError('network error')) } }))
    vi.stubGlobal('fetch', vi.fn(async () => broken))
    const { resolveShortInput } = await import('@/services/xtreamApi')

    await expect(resolveShortInput({ dns: 'http://srv.test/curto' })).rejects.toMatchObject({ code: 'CORS_OR_NETWORK_ERROR' })
  })
})

describe('xtreamApi — endereço final e detalhe técnico (auditoria 10 e 14)', () => {
  it('APK: o endereço final vem do cabeçalho X-Final-Url do motor nativo (res.url é o digitado)', async () => {
    const final = 'http://novo.test:8080/get.php?username=u&password=p&type=m3u_plus'
    vi.stubGlobal('fetch', vi.fn(async () => new Response('#EXTM3U', { headers: { 'X-Final-Url': final } })))
    const { smartFetch } = await import('@/services/xtreamApi')

    expect((await smartFetch('http://curto.test/get.php?x=1')).finalUrl).toBe(final)
  })

  it('link com usuário e senha no caminho não aparece inteiro no detalhe que vai para o suporte', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    const { fetchM3uText } = await import('@/services/xtreamApi')

    const err = await fetchM3uText('http://srv.test/playlist/USUARIO/SENHA123/m3u_plus').catch((e) => e)

    expect(err.technicalDetail).not.toMatch(/USUARIO|SENHA123/)
    expect(err.technicalDetail).toContain('http://srv.test')
    expect(err.technicalDetail).toContain('m3u_plus')
  })

  it('caminho de API (.php) continua inteiro no detalhe', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    const { fetchM3uText } = await import('@/services/xtreamApi')

    const err = await fetchM3uText('http://srv.test/painel/get.php?username=u&password=p').catch((e) => e)

    expect(err.technicalDetail).toContain('/painel/get.php')
  })
})

describe('xtreamApi — describeError', () => {
  it('erro feito para o usuário passa como está', async () => {
    const { describeError, XtreamError } = await import('@/services/xtreamApi')
    const err = new XtreamError('HTTP_ERROR', { status: 503, raw: 'HTTP 503' })

    expect(describeError(err).message).toContain('Tente de novo em alguns minutos')
    expect(describeError(err).detail).toContain('[HTTP_ERROR]')
  })

  it('erro inesperado não vai cru para a tela e não vaza senha no detalhe', async () => {
    const { describeError, UNEXPECTED_ERROR } = await import('@/services/xtreamApi')
    const err = new Error('QuotaExceededError em http://srv.test/get.php?username=u&password=senha-secreta')

    const { message, detail } = describeError(err)

    expect(message).toBe(UNEXPECTED_ERROR)
    expect(detail).toContain('[UNEXPECTED]')
    expect(detail).not.toContain('senha-secreta')
  })
})

describe('xtreamApi — 5xx de verdade não rebaixa para http', () => {
  it('painel https sobrecarregado (503) não recebe a senha em http', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}, { status: 503, statusText: 'Service Unavailable' }))
    vi.stubGlobal('fetch', fetchMock)
    const { apiRequest } = await import('@/services/xtreamApi')

    await expect(apiRequest('https://srv.test', { username: 'u', password: 'p' })).rejects.toMatchObject({ code: 'HTTP_ERROR' })
    expect(fetchMock.mock.calls.some(([url]) => String(url).startsWith('http://'))).toBe(false)
  })

  it('502 do motor nativo do Android (certificado inválido) continua tentando http', async () => {
    const fetchMock = vi.fn(async (url) =>
      String(url).startsWith('http://srv.test')
        ? jsonResponse({ user_info: { auth: 1 } })
        : jsonResponse({ error: 'NativeHttp: cert' }, { status: 502, headers: { 'X-Pulse-Native-Error': '1' } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { apiRequest } = await import('@/services/xtreamApi')

    const result = await apiRequest('https://srv.test', { username: 'u', password: 'p' })
    expect(result.downgraded).toBe(true)
  })
})

describe('xtreamApi — painel sem https de verdade (Cloudflare 525)', () => {
  const ok = () => jsonResponse({ user_info: { auth: 1, status: 'Active' }, server_info: {} })

  it('login com https: 525 (origem sem TLS) cai para http e a sessão passa a usar http nos vídeos', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) =>
      String(url).startsWith('https://') ? jsonResponse({}, { status: 525, statusText: '' }) : ok(),
    ))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { authenticate } = await import('@/services/xtreamApi')

    const result = await authenticate({ dns: 'https://srv.test', username: 'u', password: 'p' })

    expect(result.resolvedUrl).toBe('http://srv.test') // os vídeos são montados a partir daqui
    expect(result.insecure).toBe(true)
  })

  it('apiRequest que caiu para http devolve a base http (para não repetir o https quebrado)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).startsWith('http://srv.test')) return ok()
      throw new TypeError('Failed to fetch')
    }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { apiRequest } = await import('@/services/xtreamApi')

    expect((await apiRequest('https://srv.test', { username: 'u', password: 'p' })).resolvedUrl).toBe('http://srv.test')
  })
})

describe('xtreamApi — https que não responde (ystarte.top, 2026-11-10)', () => {
  const ok = () => jsonResponse({ user_info: { auth: 1, status: 'Active' }, server_info: {} })

  it('login com https: porta 443 muda (timeout) cai para http, que responde, em vez de dizer "servidor demorou"', async () => {
    const fetchMock = vi.fn((url) => (String(url).startsWith('https://') ? new Promise(() => {}) : Promise.resolve(ok())))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { authenticate } = await import('@/services/xtreamApi')

    const result = await authenticate({ dns: 'https://srv.test', username: 'u', password: 'p', timeoutMs: 50 })

    expect(String(fetchMock.mock.calls[0][0]).startsWith('https://srv.test/')).toBe(true)
    expect(result.resolvedUrl).toBe('http://srv.test') // vídeos e catálogo seguem pelo http que funciona
    expect(result.insecure).toBe(true) // a tela avisa que a senha vai sem TLS
  })

  it('http também mudo: o erro continua sendo o timeout do https (o que o usuário digitou)', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { apiRequest } = await import('@/services/xtreamApi')

    await expect(apiRequest('https://srv.test', { username: 'u', password: 'p' }, { timeoutMs: 50 })).rejects.toMatchObject({ code: 'TIMEOUT_ERROR' })
  })
})
