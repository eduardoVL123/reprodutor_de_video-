// Regras do app de PC sem depender do Electron, para o Vitest testar (RFC-027).

/**
 * Servidores Xtream quase nunca mandam CORS. Como o MainActivity do APK, o app lê as respostas sem CORS: os
 * cabeçalhos são acrescentados na resposta (nunca `webSecurity: false`, que desligaria a proteção da página toda).
 * Preflight (OPTIONS) vira 204, porque muitos painéis respondem 404/405 a ele.
 */
function withCors(responseHeaders, method) {
  const headers = {}
  for (const [name, value] of Object.entries(responseHeaders || {})) {
    if (!/^access-control-/i.test(name)) headers[name] = value
  }
  headers['Access-Control-Allow-Origin'] = ['*']
  headers['Access-Control-Allow-Headers'] = ['*']
  headers['Access-Control-Allow-Methods'] = ['GET, POST, HEAD, OPTIONS']
  headers['Access-Control-Expose-Headers'] = ['Content-Length, Content-Range']
  return method === 'OPTIONS' ? { responseHeaders: headers, statusLine: 'HTTP/1.1 204 No Content' } : { responseHeaders: headers }
}

/** A janela só navega dentro do próprio app. */
function isAppUrl(url) {
  return /^file:\/\//i.test(String(url || ''))
}

/** Só http(s) vai para o navegador do sistema; `javascript:`, `file:`, `ms-settings:` etc. são ignorados. */
function externalUrl(url) {
  return /^https?:\/\//i.test(String(url || '')) ? url : null
}

/** GUID da saída de `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid`. */
function parseMachineGuid(stdout) {
  const match = /MachineGuid\s+REG_SZ\s+([0-9a-f-]+)/i.exec(String(stdout || ''))
  return match ? match[1] : ''
}

module.exports = { withCors, isAppUrl, externalUrl, parseMachineGuid }
