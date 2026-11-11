import { readFileSync } from 'node:fs'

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

/*
 * desktop/build-env.json: variáveis públicas do build de PC, as mesmas `vars.PULSE_*` do CI. Sem elas o
 * `desktop:build` local saía sem licença, sem CSP e com preço. Não é .env porque arquivos .env* ficam fora do alcance
 * das ferramentas de IA. Caminho a partir da raiz: Vite e Vitest sempre rodam dela (e sob jsdom import.meta.url não é file:).
 */
export function desktopCsp() {
  let enabled = false
  return {
    name: 'pulse-desktop-csp',
    // O hook config roda antes de o Vite ler as variáveis; o que já veio do ambiente (CI) vence o arquivo.
    config(_config, { mode }) {
      if (mode !== 'desktop') return
      const env = JSON.parse(readFileSync('desktop/build-env.json', 'utf8'))
      for (const [key, value] of Object.entries(env)) process.env[key] ??= value
    },
    configResolved({ env }) {
      enabled = String(env.VITE_DESKTOP_BUILD || '') === '1'
    },
    transformIndexHtml(html) {
      if (!enabled) return html
      return html.replace(/(<meta charset="UTF-8" \/>)/, `$1<meta http-equiv="Content-Security-Policy" content="${DESKTOP_CSP}" />`)
    },
  }
}
