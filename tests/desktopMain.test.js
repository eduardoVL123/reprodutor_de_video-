import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'

/** desktop/main.cjs com um Electron falso que guarda janela, sessão e eventos (RFC-027). */
const require = createRequire(import.meta.url)

function on(target) {
  target.handlers = {}
  target.on = (name, fn) => {
    target.handlers[name] = fn
    return target
  }
  return target
}

async function loadMain({ lock = true } = {}) {
  const win = {
    webContents: on({ setWindowOpenHandler: () => {} }),
    removeMenu: () => {},
    loadFile: () => {},
    isMinimized: () => true,
    restore: vi.fn(),
    focus: vi.fn(),
    reload: vi.fn(),
  }
  const ses = {
    webRequest: { onHeadersReceived: () => {} },
    setPermissionRequestHandler: (fn) => (ses.request = fn),
    setPermissionCheckHandler: (fn) => (ses.check = fn),
  }
  let ready
  const app = on({
    commandLine: { appendSwitch: vi.fn() },
    requestSingleInstanceLock: () => lock,
    whenReady: vi.fn(() => (ready = Promise.resolve())),
    quit: vi.fn(),
  })
  const fakeElectron = {
    app,
    BrowserWindow: function () {
      return win
    },
    session: { fromPartition: () => ses },
    shell: {},
    ipcMain: { handle: () => {}, on: () => {} },
  }
  require.cache[require.resolve('electron')] = { exports: fakeElectron, loaded: true }
  const path = require.resolve('../desktop/main.cjs')
  delete require.cache[path]
  require(path)
  await ready
  return { app, win, ses }
}

describe('app de PC: listas http continuam em http', () => {
  it('desliga a troca automática http→https pelo registro DNS HTTPS (Cloudflare): sem isso a lista dava 525/522', async () => {
    const { app } = await loadMain()
    expect(app.commandLine.appendSwitch).toHaveBeenCalledWith('disable-features', 'UseDnsHttpsSvcb')
  })
})

describe('app de PC: uma janela só', () => {
  it('segunda cópia do app sai na hora (duas janelas brigariam pelo mesmo IndexedDB)', async () => {
    const { app } = await loadMain({ lock: false })
    expect(app.quit).toHaveBeenCalled()
    expect(app.whenReady).not.toHaveBeenCalled()
  })

  it('abrir de novo traz a janela que já existe para a frente', async () => {
    const { app, win } = await loadMain()
    app.handlers['second-instance']()
    expect(win.restore).toHaveBeenCalled()
    expect(win.focus).toHaveBeenCalled()
  })
})

describe('app de PC: permissões', () => {
  it('só tela cheia; câmera, microfone, localização e notificações negadas', async () => {
    const { ses } = await loadMain()
    const ask = (permission) => new Promise((resolve) => ses.request(null, permission, resolve))
    expect(await ask('fullscreen')).toBe(true)
    for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal']) {
      expect(await ask(p)).toBe(false)
    }
    expect(ses.check(null, 'fullscreen')).toBe(true)
    expect(ses.check(null, 'media')).toBe(false)
  })
})

describe('app de PC: página travada', () => {
  it('recarrega quando a página cai, até 3 vezes (sem laço infinito)', async () => {
    const { win } = await loadMain()
    const gone = win.webContents.handlers['render-process-gone']
    gone({}, { reason: 'clean-exit' })
    expect(win.reload).not.toHaveBeenCalled()
    for (let i = 0; i < 5; i++) gone({}, { reason: 'crashed' })
    expect(win.reload).toHaveBeenCalledTimes(3)
  })
})
