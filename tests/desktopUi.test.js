import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { flushPromises, mount } from '@vue/test-utils'

/** App de PC instalado (teste de 2026-11-11, docs/lojas/MICROSOFT-STORE-PENDENCIAS.md, T1/T2/T4). */
afterEach(async () => {
  await flushPromises()
  delete window.pulseDesktop
  document.documentElement.className = ''
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.resetModules()
})

const read = (file) => readFileSync(file, 'utf8')

describe('T1: dicas de controle remoto somem no PC', () => {
  it('o <html> do app de PC ganha is-desktop (variante desktop: do Tailwind)', async () => {
    const { applyCompatClasses } = await import('@/utils/compat')
    const root = document.createElement('html')
    applyCompatClasses(root, () => true, 'Mozilla/5.0 (Windows NT 10.0)', 0)
    expect(root.classList.contains('is-desktop')).toBe(false)
    window.pulseDesktop = { platform: 'desktop' }
    applyCompatClasses(root, () => true, 'Mozilla/5.0 (Windows NT 10.0)', 0)
    expect(root.classList.contains('is-desktop')).toBe(true)
    expect(read('tailwind.config.js')).toContain("addVariant('desktop', 'html.is-desktop &')")
  })

  it.each([
    ['src/views/Login.vue', 'Navegue com as setas e pressione OK'],
    ['src/views/Login.vue', 'Dica: no app de controle remoto da sua TV'],
    ['src/components/ListManagerModal.vue', 'Navegue com as setas e pressione OK'],
    ['src/components/SearchScreen.vue', 'aperte OK no campo para abrir o teclado do aparelho'],
  ])('%s: "%s" fica escondida no PC', (file, hint) => {
    const source = read(file)
    const at = source.indexOf(hint)
    expect(at).toBeGreaterThan(-1)
    const openTag = source.lastIndexOf('<p', at)
    expect(source.slice(openTag, source.indexOf('>', openTag))).toContain('desktop:hidden')
  })

  it('PairPanel: no PC não fala em "controle"', () => {
    expect(read('src/components/PairPanel.vue')).toMatch(/onDesktop\s*\n?\s*\? 'Escaneie o código, cole o link da lista e pronto\.'/)
  })
})

describe('T2: no PC dá para digitar no campo focado pelo teclado, sem apertar Enter antes', () => {
  async function setup({ desktop }) {
    if (desktop) window.pulseDesktop = { platform: 'desktop' }
    document.body.innerHTML = '<input id="campo" type="text" readonly="readonly" data-tv-editing="false" class="tv-focusable" />'
    const nav = await import('@/utils/spatialNavigation')
    nav.initSpatialNavigation()
    const input = document.getElementById('campo')
    input.focus()
    return { input, nav }
  }

  const press = (key) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

  it('PC: a primeira letra já libera o campo', async () => {
    const { input, nav } = await setup({ desktop: true })
    press('a')
    expect(input.readOnly).toBe(false)
    expect(nav.isEditingTextField(input)).toBe(true)
  })

  it('PC: atalhos (Ctrl+…) e setas não liberam o campo', async () => {
    const { input } = await setup({ desktop: true })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
    press('ArrowDown')
    expect(input.readOnly).toBe(true)
  })

  it('TV: continua travado até o OK (não abre o teclado do aparelho sem querer)', async () => {
    const { input } = await setup({ desktop: false })
    press('a')
    expect(input.readOnly).toBe(true)
  })
})

describe('T4: Termos de uso na janela de 720 px', () => {
  it('o botão Aceitar (com o foco) rola para a vista só o necessário', async () => {
    const scrolled = []
    Element.prototype.scrollIntoView = function (opts) {
      scrolled.push([this.id, opts])
    }
    vi.stubEnv('VITE_PAIR_BASE_URL', '')
    vi.stubEnv('VITE_LICENSE_BASE_URL', '')
    vi.doMock('@/router', () => ({ markFtueAccepted: vi.fn() }))
    const { routerKey } = await import('vue-router')
    const { default: FTUE } = await import('@/views/FTUE.vue')
    const wrapper = mount(FTUE, { global: { provide: { [routerKey]: { replace: vi.fn() } } }, attachTo: document.body })
    await flushPromises()
    expect(document.activeElement.id).toBe('ftue-accept')
    expect(scrolled).toContainEqual(['ftue-accept', { block: 'nearest' }])
    wrapper.unmount()
    delete Element.prototype.scrollIntoView
  })
})
