// App de PC (RFC-024): o mesmo build das TVs (dist/, script clássico por file://) numa janela do Electron.
const { app, BrowserWindow, session, shell, ipcMain } = require('electron')
const { execFile } = require('node:child_process')
const path = require('node:path')
const { withCors, isAppUrl, externalUrl, parseMachineGuid } = require('./rules.cjs')

// Domínios na Cloudflare publicam registro DNS HTTPS, e o Chromium troca http:// por https:// sozinho ao vê-lo.
// Muitos painéis não têm https (a Cloudflare devolve 525/522): a lista que abre no APK e na TV falhava no PC.
app.commandLine.appendSwitch('disable-features', 'UseDnsHttpsSvcb')

const PARTITION = 'persist:pulse'
const INDEX = path.join(__dirname, '..', 'dist', 'index.html')

/** Sem CORS, como no APK (regras em rules.cjs). */
function allowCors(ses) {
  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    callback(withCors(details.responseHeaders, details.method))
  })
}

/** MachineGuid do Windows: sobrevive a reinstalar o app. Vai cru só até o preload; o app guarda apenas o hash. */
function machineGuid() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('')
    execFile('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true }, (err, out) => {
      resolve(err ? '' : parseMachineGuid(out))
    })
  })
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 960,
    minHeight: 540,
    backgroundColor: '#0b0f0c',
    autoHideMenuBar: true,
    webPreferences: {
      partition: PARTITION,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  win.removeMenu()

  // A janela nunca sai do app: links externos (WhatsApp, planos) abrem no navegador do sistema.
  const openOutside = (url) => {
    if (externalUrl(url)) shell.openExternal(url)
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    openOutside(url)
  })

  // F11: tela cheia (no PC não há tecla de TV para isso).
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      event.preventDefault()
      win.setFullScreen(!win.isFullScreen())
    }
  })

  // Página caiu (memória, GPU): recarrega em vez de deixar a janela preta; até 3 vezes, para não entrar em laço.
  let crashes = 0
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit' && ++crashes <= 3) win.reload()
  })

  win.loadFile(INDEX)
  return win
}

/** Só a tela cheia do player; câmera, microfone, localização, notificações etc. ficam negados. */
function lockPermissions(ses) {
  ses.setPermissionRequestHandler((_webContents, permission, callback) => callback(permission === 'fullscreen'))
  ses.setPermissionCheckHandler((_webContents, permission) => permission === 'fullscreen')
}

ipcMain.handle('pulse:machineId', () => machineGuid())
ipcMain.on('pulse:exit', () => app.quit())

// Uma cópia só: duas janelas brigariam pelo mesmo IndexedDB (listas e licença) da sessão persist:pulse.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let mainWindow = null
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })
  app.whenReady().then(() => {
    const ses = session.fromPartition(PARTITION)
    allowCors(ses)
    lockPermissions(ses)
    mainWindow = createWindow()
  })
}

app.on('window-all-closed', () => app.quit())

module.exports = { allowCors } // para o teste (tests/desktopCors.test.js); o Electron ignora o export
