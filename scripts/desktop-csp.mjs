/**
 * CSP do app de PC (RFC-027): só com VITE_DESKTOP_BUILD=1. Script só do próprio pacote; listas e vídeo de qualquer
 * servidor (é um reprodutor de listas do usuário). Estilo inline fica liberado pelo <style> do index.html e :style do Vue.
 */
export const DESKTOP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  'connect-src *',
  'media-src * blob:',
  'img-src * data: blob:',
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

export function desktopCsp() {
  let enabled = false
  return {
    name: 'pulse-desktop-csp',
    configResolved({ env }) {
      enabled = String(env.VITE_DESKTOP_BUILD || '') === '1'
    },
    transformIndexHtml(html) {
      if (!enabled) return html
      return html.replace(/(<meta charset="UTF-8" \/>)/, `$1<meta http-equiv="Content-Security-Policy" content="${DESKTOP_CSP}" />`)
    },
  }
}
