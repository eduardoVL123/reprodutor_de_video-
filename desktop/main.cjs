// App de PC (RFC-024): o mesmo build das TVs (dist/, script clássico por file://) numa janela do Electron.
const { app, BrowserWindow, session, shell, ipcMain } = require('electron')
const { execFile } = require('node:child_process')
const path = require('node:path')
const { withCors, isAppUrl, externalUrl, parseMachineGuid } = require('./rules.cjs')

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

  win.loadFile(INDEX)
  return win
}

ipcMain.handle('pulse:machineId', () => machineGuid())
ipcMain.on('pulse:exit', () => app.quit())

app.whenReady().then(() => {
  allowCors(session.fromPartition(PARTITION))
  createWindow()
})

app.on('window-all-closed', () => app.quit())

module.exports = { allowCors } // para o teste (tests/desktopCors.test.js); o Electron ignora o export
