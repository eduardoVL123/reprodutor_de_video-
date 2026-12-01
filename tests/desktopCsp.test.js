import { describe, it, expect, afterEach } from 'vitest'
import { desktopCsp, DESKTOP_CSP } from '../scripts/desktop-csp.mjs'

const HTML = '<html><head><meta charset="UTF-8" /><title>Pulse Player</title></head><body></body></html>'

function run(env) {
  const plugin = desktopCsp()
  plugin.configResolved({ env })
  return plugin.transformIndexHtml(HTML)
}

describe('desktopCsp: variáveis do build de PC (RFC-027)', () => {
  const KEYS = ['VITE_DESKTOP_BUILD', 'VITE_LICENSE_BASE_URL']
  afterEach(() => KEYS.forEach((k) => delete process.env[k]))

  it('--mode desktop carrega desktop/build-env.json antes do Vite ler as variáveis', () => {
    desktopCsp().config({}, { mode: 'desktop' })
    expect(process.env.VITE_DESKTOP_BUILD).toBe('1')
    expect(process.env.VITE_LICENSE_BASE_URL).toBe('https://pulseplayer.com.br')
  })

  it('variável já definida (CI) vence o arquivo', () => {
    process.env.VITE_LICENSE_BASE_URL = 'https://teste.local'
    desktopCsp().config({}, { mode: 'desktop' })
    expect(process.env.VITE_LICENSE_BASE_URL).toBe('https://teste.local')
  })

  it('outros modos (TVs, APK, dev) não recebem nada', () => {
    desktopCsp().config({}, { mode: 'production' })
    expect(process.env.VITE_DESKTOP_BUILD).toBeUndefined()
  })
})

describe('desktopCsp (RFC-027)', () => {
  it('sem VITE_DESKTOP_BUILD o HTML não muda (TVs, APK e dev)', () => {
    expect(run({})).toBe(HTML)
  })

  it('no build de desktop põe a CSP logo depois do charset', () => {
    const html = run({ VITE_DESKTOP_BUILD: '1' })
    expect(html).toContain(`<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="${DESKTOP_CSP}" />`)
  })

  it('script só do próprio app; listas e vídeo de qualquer servidor', () => {
    expect(DESKTOP_CSP).toContain("script-src 'self';")
    expect(DESKTOP_CSP).not.toMatch(/script-src[^;]*unsafe/)
    expect(DESKTOP_CSP).toContain('connect-src *')
    expect(DESKTOP_CSP).toContain('media-src * blob:')
    expect(DESKTOP_CSP).toContain("worker-src 'self' blob:")
    expect(DESKTOP_CSP).toContain("object-src 'none'")
  })
})
