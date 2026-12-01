/**
 * Compatibilidade com WebViews de Smart TVs antigas (Chromium 63+ em Tizen 5 / webOS 5).
 */

/** `gap` em flexbox só existe a partir do Chromium 84; mede com dois filhos vazios e `row-gap: 1px`. */
export function supportsFlexGap(doc = document) {
  const box = doc.createElement('div')
  box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden'
  box.appendChild(doc.createElement('div'))
  box.appendChild(doc.createElement('div'))
  doc.body.appendChild(box)
  const supported = box.scrollHeight === 1
  doc.body.removeChild(box)
  return supported
}

/**
 * Celular ou tablet (aparelho de mão): Android ou iPhone com tela de toque. A identificação nativa PulsePlayerTV
 * prevalece: uma TV/emulador pode anunciar toque e "Mobile" no User-Agent. Tablet entra junto (RFC-023: deitado
 * usa o layout do celular deitado; em pé, o do celular em pé). Largura não serve: TVs Android de 960px pegariam a regra.
 */
export function isPhone(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints || 0) {
  return !/\bPulsePlayerTV\b/i.test(ua) && touchPoints > 0 && /iPhone|iPod|Android/i.test(ua)
}

/**
 * Marca o <html>: `no-flex-gap` quando preciso (o CSS troca o gap por margens, ver tailwind.config.js) e
 * `is-phone` em celular (o CSS aumenta a escala da fonte e os alvos de toque, ver style.css).
 */
export function applyCompatClasses(
  root = document.documentElement,
  flexGapSupported = supportsFlexGap,
  ua = navigator.userAgent,
  touchPoints = navigator.maxTouchPoints || 0,
) {
  if (!flexGapSupported()) root.classList.add('no-flex-gap')
  if (isPhone(ua, touchPoints)) root.classList.add('is-phone')
  // App de PC (RFC-027): teclado e mouse, sem controle remoto; `desktop:hidden` esconde as dicas de TV.
  if (typeof window !== 'undefined' && window.pulseDesktop) root.classList.add('is-desktop')
}
