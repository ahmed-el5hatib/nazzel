/**
 * Captures the README screenshots from the built renderer.
 *
 * It loads out/renderer/index.html with the real preload and the real CSS, and
 * feeds the window the same job payloads the main process would send, so the
 * images are a render of the actual DOM rather than a mockup. Three states are
 * written: the queue with every status, the empty state, and "all caught up".
 *
 *   npx electron-vite build && npx electron scripts/screenshot.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(ROOT, 'docs', 'screenshots')
const WIDTH = 1180
const HEIGHT = 780

const settings = {
  downloadDir: 'C:\\Users\\Ahmed\\Downloads',
  connections: 8,
  maxConcurrent: 2,
  ytdlpPath: null,
  ffmpegPath: null,
  cookiesFromBrowser: null,
  bridgeEnabled: true,
  bridgePort: 47821,
  bridgeToken: '9f2c1d7a4b8e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60',
  autoUpdate: true,
  clipboardWatch: true
}
const bridge = { running: true, port: 47821, error: null }
const update = {
  enabled: true,
  state: 'up-to-date',
  currentVersion: '0.1.5',
  version: null,
  percent: null,
  error: null,
  checkedAt: Date.now()
}
const tools = {
  ytdlp: { available: true, path: null, version: '2026.12.06', how: 'bundled with Nazzel' },
  ffmpeg: { available: true, path: null }
}

const now = Date.now()
const job = (id, extra) => ({
  id,
  url: 'https://example.com/file',
  kind: 'file',
  status: 'queued',
  title: 'file',
  host: 'example.com',
  filePath: null,
  totalBytes: null,
  downloadedBytes: 0,
  speed: 0,
  etaSeconds: null,
  connections: 8,
  formatId: null,
  formatLabel: null,
  extractAudioTo: null,
  error: null,
  createdAt: now - 1000,
  finishedAt: null,
  resumable: true,
  subtitleFiles: [],
  subtitleLangs: null,
  ...extra
})

const queueState = [
  job('a', {
    title: '200MB.zip',
    host: 'download.thinkbroadband.com',
    status: 'downloading',
    totalBytes: 209715200,
    downloadedBytes: 142606336,
    speed: 24.6 * 1024 * 1024,
    etaSeconds: 26,
    createdAt: now - 7000
  }),
  job('b', {
    title: '50MB.zip',
    host: 'download.thinkbroadband.com',
    status: 'queued',
    totalBytes: 52428800,
    createdAt: now - 6000
  }),
  job('c', {
    title: 'ubuntu-24.04-desktop-amd64.iso',
    host: 'download.thinkbroadband.com',
    status: 'paused',
    totalBytes: 3145728000,
    downloadedBytes: 1887436800,
    createdAt: now - 5000
  }),
  job('d', {
    title: 'does-not-exist.zip',
    host: 'download.thinkbroadband.com',
    status: 'error',
    error: 'HTTP 404 Not Found — the server refused the request',
    createdAt: now - 4000,
    finishedAt: now - 3000
  }),
  job('e', {
    title: 'old-download.iso',
    host: 'download.blender.org',
    status: 'canceled',
    totalBytes: 734003200,
    downloadedBytes: 209715200,
    createdAt: now - 3000,
    finishedAt: now - 2000
  }),
  job('f', {
    title: 'README.txt',
    host: 'raw.githubusercontent.com',
    status: 'completed',
    totalBytes: 6034,
    downloadedBytes: 6034,
    filePath: 'README.txt',
    createdAt: now - 2000,
    finishedAt: now - 1000
  })
]

const doneState = [
  job('g', {
    title: 'trailer_480p [trailer_480p].mov',
    host: 'download.blender.org',
    kind: 'video',
    status: 'completed',
    formatLabel: 'Best quality',
    totalBytes: 11061011,
    downloadedBytes: 11061011,
    filePath: 'trailer.mov',
    createdAt: now - 2000,
    finishedAt: now - 1000
  }),
  job('h', {
    title: 'README.txt',
    host: 'raw.githubusercontent.com',
    status: 'completed',
    totalBytes: 6034,
    downloadedBytes: 6034,
    filePath: 'README.txt',
    createdAt: now - 3000,
    finishedAt: now - 1500
  })
]

ipcMain.handle('nazzel:state', () => ({ jobs: queueState, settings, tools, bridge, update, version: '0.1.5' }))
ipcMain.handle('nazzel:update-check', () => update)
ipcMain.handle('nazzel:update-install', () => ({ ok: true }))

const playlist = {
  title: 'Learn TypeScript - full course',
  uploader: 'Nazzel',
  count: 12,
  countExact: true,
  truncated: false,
  entries: [
    { index: 1, id: 'aaaaaaaaaaa', title: '01 - Why TypeScript', durationSeconds: 754 },
    { index: 2, id: 'bbbbbbbbbbb', title: '02 - Types that carry their weight', durationSeconds: 913 },
    { index: 3, id: 'ccccccccccc', title: '03 - Narrowing without casts', durationSeconds: 682 },
    { index: 4, id: 'ddddddddddd', title: '04 - Generics, slowly', durationSeconds: 1102 },
    { index: 5, id: 'eeeeeeeeeee', title: '05 - Modules and boundaries', durationSeconds: 840 }
  ]
}
ipcMain.handle('nazzel:list-playlist', () => playlist)
ipcMain.handle('nazzel:list-formats', () => ({ title: 'clip', formats: [], subtitles: [], automaticCaptions: [] }))

ipcMain.handle('nazzel:extension-folder', () => ({
  path: 'C:\\Users\\Ahmed\\AppData\\Roaming\\nazzel\\extension',
  exists: true,
  files: 6,
  error: null
}))
ipcMain.handle('nazzel:open-extensions-page', () => ({ asked: true, url: 'edge://extensions' }))
ipcMain.handle('nazzel:new-bridge-token', () => settings)
for (const channel of ['nazzel:pause', 'nazzel:resume', 'nazzel:cancel', 'nazzel:remove', 'nazzel:retry']) {
  ipcMain.handle(channel, () => undefined)
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: '#f4f7fa',
    webPreferences: {
      preload: path.join(ROOT, 'out', 'preload', 'index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  win.webContents.on('console-message', (...args) => {
    const details = args[1]
    const message = details && typeof details === 'object' ? details.message : args[2]
    const level = details && typeof details === 'object' ? details.level : args[1]
    console.log(`[renderer:${level}]`, message)
  })
  win.webContents.on('render-process-gone', (_event, details) => {
    console.log('[renderer gone]', JSON.stringify(details))
  })
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.log('[preload error]', preloadPath, error && error.stack)
  })

  await win.loadFile(path.join(ROOT, 'out', 'renderer', 'index.html'))
  await wait(2500)

  const shoot = async (name) => {
    const image = await win.webContents.capturePage()
    fs.mkdirSync(OUT, { recursive: true })
    const file = path.join(OUT, `${name}.png`)
    fs.writeFileSync(file, image.toPNG())
    console.log('wrote', file, image.getSize())
  }

  await shoot('shot-states')
  win.webContents.send('nazzel:jobs', [])
  await wait(900)
  await shoot('shot-empty')
  win.webContents.send('nazzel:jobs', doneState)
  await wait(900)
  await shoot('shot-done')


  // The playlist panel, with the quality picker 0.1.10 adds.
  await win.webContents.executeJavaScript(
    `(() => {
       const input = document.querySelector('.url-input')
       const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
       setter.call(input, 'https://www.youtube.com/playlist?list=PLnazzeldemo')
       input.dispatchEvent(new Event('input', { bubbles: true }))
       return true
     })()`
  )
  await wait(2000)
  await shoot('shot-playlist')

  // The update banner on the main window, which is what 0.1.8 adds.
  win.webContents.send('nazzel:update', {
    enabled: true,
    state: 'ready',
    currentVersion: '0.1.7',
    version: '0.1.8',
    percent: 100,
    error: null,
    checkedAt: Date.now()
  })
  await wait(900)
  const popupShown = await win.webContents.executeJavaScript(
    `Boolean(document.querySelector('.overlay .dialog'))`
  )
  console.log('launch popup shown with no interaction:', popupShown)
  await shoot('shot-update-popup')
  await win.webContents.executeJavaScript(
    `const btn = [...document.querySelectorAll('.dialog-actions button')].find(b => b.textContent.indexOf('\u0644\u0627\u062d\u0642') === 0); if (btn) btn.click(); true`
  )
  await wait(600)
  const bannerShown = await win.webContents.executeJavaScript(
    `Boolean(document.querySelector('.update-banner'))`
  )
  console.log('banner rendered after dismissing the popup:', bannerShown)
  await shoot('shot-update-banner')
  await win.webContents.executeJavaScript(
    `const later = document.querySelector('.update-banner .ghost'); if (later) later.click(); true`
  )
  await wait(500)

  // The Browser extension section of Settings, which is what 0.1.2 adds.
  await win.webContents.executeJavaScript(
    `document.querySelector('button[title="Settings"]').click()`
  )
  await wait(700)
  await win.webContents.executeJavaScript(
    `document.querySelector('.dialog-body').scrollTop = 0`
  )
  await wait(400)
  await shoot('shot-settings')

  app.exit(0)
})

setTimeout(() => app.exit(1), 60000)
