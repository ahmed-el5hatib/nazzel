import { app, BrowserWindow, clipboard, ipcMain, nativeTheme, Notification, shell, dialog } from 'electron'
import * as path from 'node:path'
import * as fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { DownloadManager } from './engine/manager.js'
import { listPlaylistInfo, listVideoInfo, resolveFfmpeg, resolveYtDlp, type YtDlpTool } from './engine/ytdlp.js'
import {
  installFfmpeg,
  installWhisper,
  installYtDlp,
  installYtDlpNewest,
  whisperTrust,
  type ToolTrustState
} from './engine/install-tools.js'
import { toolTrust } from './engine/tool-integrity.js'
import { ffmpegAssetName, ytdlpAssetName } from '../shared/tool-sources.js'
import { loadSettings, newBridgeToken, normalizeSettings, saveSettings } from './engine/settings.js'
import { startBridge, type BridgeHandle, type BridgeRequest } from './engine/bridge.js'
import { materializeExtension, type ExtensionFolder } from './engine/extension-bundle.js'
import { sniffPage } from './engine/sniffer.js'
import { makeBackup, mergeImport, parseBackup } from './engine/backup.js'
import { Updater } from './engine/updater.js'
import { ClipboardWatcher, type DownloadLink } from './engine/clipboard-watch.js'
import type { Settings } from './engine/types.js'
import { isVideoUrl } from '../shared/video-hosts.js'
import { extractLink } from '../shared/bulk-links.js'
import { clampIndexes, normalizeAudioChoice, normalizeSubtitleChoice } from '../shared/video-plan.js'
import { modelFile, whisperBinaryName } from '../shared/transcribe.js'
import { lectureFolder } from '../shared/lecture.js'
import { portableDataDir } from '../shared/portable.js'
import { bi } from '../shared/i18n-error.js'

/** The only external links the app opens, both from About. */
const ANDROID_DOWNLOAD =
  'https://github.com/ahmed-el5hatib/nazzel-android/releases/latest/download/nazzel-android.apk'

const ABOUT_LINKS = new Set([
  'https://github.com/ahmed-el5hatib',
  'https://www.linkedin.com/in/el5hatib',
  ANDROID_DOWNLOAD
])

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null
let manager: DownloadManager | null = null
let settings: Settings
let ytDlp: YtDlpTool | null = null
let ffmpegPath: string | null = null
let bridge: BridgeHandle | null = null
let bridgeError: string | null = null
let extensionFolder: ExtensionFolder | null = null
let updater: Updater | null = null
let clipboardWatcher: ClipboardWatcher | null = null
/**
 * URLs that went into the queue in this session, so the clipboard and the
 * browser extension never add the same link twice. Memory only: it is not
 * written to disk, and it is gone when the app closes.
 */
const recentQueue = new Map<string, { id: string; at: number }>()
const RECENT_QUEUE_MS = 10 * 60 * 1000

function userData(...parts: string[]): string {
  return path.join(app.getPath('userData'), ...parts)
}

function settingsPath(): string {
  return userData('settings.json')
}

function toolsDir(): string {
  return userData('bin')
}

function modelsDir(): string {
  return userData('models')
}

/** The helper binaries the Settings window can install. */
type InstallableTool = 'ytdlp' | 'ytdlp-newest' | 'ffmpeg' | 'whisper'

/**
 * Where whisper.cpp stands: 'missing', 'verified', or present and refused. Set
 * by refreshTools, because deciding it means hashing the binary.
 */
let whisperTrustState: ToolTrustState = 'missing'

/** whisper.cpp and the model it loads, once both are on disk and the build is trusted. */
function whisperPaths(): { path: string; modelPath: string } | null {
  if (whisperTrustState !== 'verified') return null
  const exe = path.join(toolsDir(), 'whisper', whisperBinaryName(process.platform))
  const model = path.join(modelsDir(), modelFile(settings.transcribeModel))
  return fs.existsSync(exe) && fs.existsSync(model) ? { path: exe, modelPath: model } : null
}

function windowIconPath(): string {
  const file = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  return app.isPackaged
    ? path.join(process.resourcesPath, file)
    : path.join(__dirname, '../../resources', file)
}

/** The extension that ships inside the app, and the copy the user points a browser at. */
function bundledExtensionDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'extension')
    : path.join(__dirname, '../../extension')
}

function installedExtensionDir(): string {
  return path.join(app.getPath('userData'), 'extension')
}

function bundledToolsDir(): string {
  return path.join(process.resourcesPath ?? __dirname, 'bin')
}

/**
 * Tool files sitting in the tools directory that the app will not run because
 * their digest was never verified, or no longer matches. The Settings card says
 * so instead of leaving the user with a silent "not installed".
 */
let unverifiedTools = { ytdlp: false, ffmpeg: false }

async function refreshTools(): Promise<void> {
  ytDlp = await resolveYtDlp({
    configuredPath: settings.ytdlpPath,
    toolsDir: toolsDir(),
    bundledDir: bundledToolsDir()
  })
  ffmpegPath = await resolveFfmpeg(settings.ffmpegPath, toolsDir(), bundledToolsDir())
  unverifiedTools = {
    ytdlp: (await toolTrust(toolsDir(), ytdlpAssetName(process.platform))) === 'unverified',
    ffmpeg: (await toolTrust(toolsDir(), ffmpegAssetName(process.platform))) === 'unverified'
  }
  whisperTrustState = await whisperTrust(toolsDir())
  manager?.setTools({ ytdlp: ytDlp, ffmpeg: ffmpegPath, whisper: whisperPaths() })
}

function toolState(): unknown {
  return {
    ytdlp: {
      available: Boolean(ytDlp),
      path: ytDlp?.path ?? null,
      version: ytDlp?.version ?? null,
      how: ytDlp?.how ?? null,
      unverified: unverifiedTools.ytdlp
    },
    ffmpeg: { available: Boolean(ffmpegPath), path: ffmpegPath, unverified: unverifiedTools.ffmpeg },
    whisper: {
      available: Boolean(whisperPaths()),
      path: whisperPaths()?.path ?? null,
      model: settings.transcribeModel,
      unverified: whisperTrustState === 'unverified'
    }
  }
}

function broadcast(channel: string, payload: unknown): void {
  mainWindow?.webContents.send(channel, payload)
}

function bridgeStatus(): { running: boolean; port: number; error: string | null } {
  return { running: Boolean(bridge), port: bridge?.port ?? settings.bridgePort, error: bridgeError }
}

function recentQueueId(url: string): string | null {
  const now = Date.now()
  for (const [key, entry] of recentQueue) {
    if (now - entry.at > RECENT_QUEUE_MS) recentQueue.delete(key)
  }
  return recentQueue.get(url)?.id ?? null
}

function noteQueued(url: string, id: string): void {
  recentQueue.set(url, { id, at: Date.now() })
}

function notifyQueued(link: DownloadLink): void {
  // The window is the signal that always works: a grabbed link must never look
  // like it appeared out of nowhere, even on a machine with no notification
  // service. The toast names the file on top of that.
  try {
    mainWindow?.flashFrame(true)
  } catch {
    /* flashing is a courtesy, not a requirement */
  }
  try {
    if (!Notification.isSupported()) return
    new Notification({
      title: bi('اتضاف لنزّل', 'Added to Nazzel'),
      body: `${link.fileName}\n${bi('من', 'from')} ${link.host}`
    }).show()
  } catch {
    /* a missing notification service must never stop the download */
  }
}

/** A copied link arrived. Same rules as any other file job, plus a dedupe check. */
function queueFromClipboard(link: DownloadLink): void {
  if (!manager) return
  if (recentQueueId(link.url)) return
  const existing = manager.activeWithUrl(link.url)
  if (existing) {
    noteQueued(link.url, existing.id)
    return
  }
  const job = manager.add({
    url: link.url,
    kind: 'file',
    selector: null,
    formatLabel: null,
    extractAudioTo: null,
    scope: 'single'
  })
  noteQueued(link.url, job.id)
  notifyQueued(link)
}

function applyClipboardSetting(): void {
  if (!settings.clipboardWatch) {
    clipboardWatcher?.stop()
    clipboardWatcher = null
    return
  }
  if (clipboardWatcher) return
  clipboardWatcher = new ClipboardWatcher({
    read: () => clipboard.readText(),
    onLink: (link) => queueFromClipboard(link)
  })
  clipboardWatcher.start()
}

/**
 * The browser extension's way in. Same rules as the Add bar: a video URL can
 * only become a video job, and a video job needs yt-dlp.
 */
async function queueFromBridge(request: BridgeRequest): Promise<{ id: string; title: string }> {
  if (!manager) throw new Error('The download queue is not ready yet')
  if (request.kind === 'video' && !ytDlp) {
    throw new Error(bi(
      'yt-dlp مش موجود، والرابط ده صفحة فيديو مش ملف. ثبّته من Settings وبعدين جرّب تاني.',
      'yt-dlp is not installed, and this link is a video page rather than a file. Install it in Settings and try again.'
    ))
  }
  if (isVideoUrl(request.url) && request.kind !== 'video') {
    throw new Error(bi('الرابط ده فيديو، محتاج وضع الفيديو', 'This link is a video and needs video mode'))
  }
  // The clipboard watcher may have taken the same link a moment ago.
  const already = recentQueueId(request.url)
  if (already) {
    const known = manager.get(already)
    if (known) return { id: known.id, title: known.title }
  }
  const job = manager.add({
    url: request.url,
    kind: request.kind,
    title: request.title,
    selector: null,
    formatLabel: null,
    extractAudioTo: null,
    scope: 'single'
  })
  noteQueued(request.url, job.id)
  return { id: job.id, title: job.title }
}

async function restartBridge(): Promise<void> {
  if (bridge) {
    await bridge.close()
    bridge = null
  }
  bridgeError = null
  if (!settings.bridgeEnabled) {
    broadcast('nazzel:bridge', bridgeStatus())
    return
  }
  try {
    bridge = await startBridge({
      port: settings.bridgePort,
      token: settings.bridgeToken,
      version: app.getVersion(),
      queue: queueFromBridge
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    bridgeError =
      (err as NodeJS.ErrnoException)?.code === 'EADDRINUSE'
        ? `Port ${settings.bridgePort} is already used by another program — pick a different port`
        : message
  }
  broadcast('nazzel:bridge', bridgeStatus())
}

/**
 * Look for a new version on launch and offer it. Started once, from the app's
 * own start: an update check must not depend on anything the person does.
 */
function startUpdater(): void {
  if (updater) return
  // An update never restarts the app while something is downloading.
  const busy = (): boolean => {
    const jobs = manager?.list() ?? []
    return jobs.some((job) => ['queued', 'probing', 'downloading', 'processing'].includes(job.status))
  }
  updater = new Updater({
    enabled: settings.autoUpdate,
    currentVersion: app.getVersion(),
    canInstall: () => !busy(),
    // Only a packaged build has an update feed to read.
    canCheck: () => app.isPackaged
  })
  updater.on('status', (status) => broadcast('nazzel:update', status))
  updater.start()
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 940,
    minHeight: 620,
    show: false,
    backgroundColor: '#f4f7fa',
    title: 'Nazzel',
    icon: windowIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // A click on a link must not turn the download manager into a browser.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault()
      if (ABOUT_LINKS.has(url)) void shell.openExternal(url)
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) {
    void mainWindow.loadURL(devUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle('nazzel:state', () => ({
    jobs: manager?.list() ?? [],
    portableDataDir: portableDir,
    settings,
    tools: toolState(),
    bridge: bridgeStatus(),
    update: updater?.getStatus() ?? null,
    version: app.getVersion()
  }))

  ipcMain.handle(
    'nazzel:add',
    (
      _event,
      input: {
        url: string
        kind?: 'file' | 'video'
        selector?: string
        formatLabel?: string
        extractAudioTo?: 'mp3' | 'm4a' | null
        audioBitrateKbps?: number | null
        scope?: 'single' | 'playlist'
        playlistTitle?: string | null
        playlistCount?: number | null
        playlistItems?: number[] | null
        subtitleLangs?: string[] | null
        subtitleAuto?: boolean
        startAt?: number | null
        transcribe?: boolean
        folder?: string | null
        archive?: boolean
        referer?: string | null
      }
    ) => {
      if (!manager) throw new Error('The download queue is not ready yet')
      // The link may arrive inside the message someone copied it from.
      const pasted = String(input?.url ?? '').trim()
      const { url: found, found: linkCount } = extractLink(pasted)
      if (!found && linkCount > 1) {
        throw new Error(
          bi(
            'في أكتر من لينك في النص ده — استخدم «كذا لينك مع بعض» تحت خانة اللينك.',
            'There is more than one link in that text — use "Add multiple links" under the link box.'
          )
        )
      }
      const url = found ?? pasted
      if (!/^https?:\/\//i.test(url)) throw new Error('That does not look like a link (it should start with http or https)')
      const already = manager.activeWithUrl(url)
      if (already) {
        throw new Error(
          bi(
            'اللينك ده في القائمة بالفعل وبيتنزّل دلوقتي — مش محتاج تضيفه تاني.',
            'That link is already in the list and on its way — no need to add it again.'
          )
        )
      }
      if (input.kind === 'video' && !ytDlp) {
        throw new Error(
          bi(
            'yt-dlp مش موجود، والرابط ده صفحة فيديو مش ملف. ثبّته من Settings وبعدين جرّب تاني.',
            'yt-dlp is not installed, and this link is a video page rather than a file. Install it in Settings and try again.'
          )
        )
      }
      // A deleted download folder is not a reason to refuse the link: Nazzel can
      // make it again, and refusing here sent people to Settings over a folder
      // they had simply removed. Only a folder it cannot create — a drive that is
      // not plugged in, a place it may not write — stops the add.
      if (!fs.existsSync(settings.downloadDir)) {
        try {
          fs.mkdirSync(settings.downloadDir, { recursive: true })
        } catch {
          throw new Error(
            bi(
              'فولدر التحميلات مش موجود ومش قادرين نعمله — يمكن يكون على درايف مش موصول. اختار مكان تاني من الإعدادات.',
              'The download folder is not there and could not be created — it may be on a drive that is not connected. Pick another place in Settings.'
            )
          )
        }
      }
      try {
        fs.accessSync(settings.downloadDir, fs.constants.W_OK)
      } catch {
        throw new Error(
          bi(
            'البرنامج مش مسموح له يكتب في فولدر التحميلات. اختار مجلد تاني من الإعدادات.',
            'Nazzel is not allowed to write in the download folder. Pick another folder in Settings.'
          )
        )
      }
      if (isVideoUrl(url) && input.kind !== 'video') {
        throw new Error(bi('الرابط ده فيديو، لازم يتحوّل لوضع الفيديو الأول — اضغط Add video.', 'This is a video page. Switch it to video mode — press Add video.'))
      }

      if (input.startAt != null && (!Number.isFinite(input.startAt) || input.startAt <= Date.now())) {
        throw new Error('Choose a future start time, or clear it to start without a schedule.')
      }
      const isVideo = input.kind === 'video'
      const archive = input.archive === undefined ? settings.playlistArchive : input.archive === true
      const audio = isVideo ? normalizeAudioChoice(input.extractAudioTo ? { format: input.extractAudioTo, bitrateKbps: input.audioBitrateKbps } : null, Boolean(ffmpegPath)) : null
      const subtitles = isVideo
        ? normalizeSubtitleChoice({ langs: input.subtitleLangs, includeAuto: input.subtitleAuto })
        : null
      const scope = isVideo && input.scope === 'playlist' ? 'playlist' : 'single'
      const count = typeof input.playlistCount === 'number' && input.playlistCount > 0 ? input.playlistCount : null
      const items =
        scope === 'playlist' && Array.isArray(input.playlistItems)
          ? clampIndexes(
              input.playlistItems.filter((value) => Number.isInteger(value) && value > 0),
              count
            )
          : null
      if (scope === 'playlist' && Array.isArray(input.playlistItems) && items && items.length === 0) {
        throw new Error(bi('اختار فيديو واحد على الأقل من القائمة، أو سيبها كلها.', 'Pick at least one video from the playlist, or leave it as the whole list.'))
      }

      return manager.add({
        url,
        startAt: typeof input.startAt === 'number' ? input.startAt : null,
        kind: isVideo ? 'video' : 'file',
        selector: input.selector ?? null,
        formatLabel: input.formatLabel ?? null,
        extractAudioTo: audio && audio.format !== 'native' ? audio.format : null,
        audioBitrateKbps: audio && audio.format !== 'native' ? audio.bitrateKbps : null,
        scope,
        playlistTitle: input.playlistTitle ?? null,
        playlistCount: count,
        playlistItems: items,
        subtitleLangs: subtitles?.langs ?? null,
        subtitleAuto: subtitles?.includeAuto ?? false,
        // The switch in Settings decides the default; the per-job box can ask
        // for one job on its own even when it is off.
        transcribe: input.transcribe === true || settings.transcribeAfterDownload,
        // Only a plain name ever reaches the disk: the renderer sends a course
        // name, and lectureFolder has already stripped it of separators.
        folder: typeof input.folder === 'string' && input.folder.trim() ? lectureFolder(input.folder) : null,
        // The Settings switch decides for every playlist; a caller may still ask
        // for one job on its own.
        archive,
        referer: typeof input.referer === 'string' ? input.referer : null
      })
    }
  )

  ipcMain.handle('nazzel:list-formats', async (_event, url: string) => {
    if (!ytDlp) throw new Error('yt-dlp is not installed yet. Open Settings and install it first.')
    return listVideoInfo(url, {
      tool: ytDlp,
      cookiesFromBrowser: settings.cookiesFromBrowser,
      ffmpegAvailable: Boolean(ffmpegPath)
    })
  })

  ipcMain.handle('nazzel:list-playlist', async (_event, url: string) => {
    if (!ytDlp) throw new Error('yt-dlp is not installed yet. Open Settings and install it first.')
    return listPlaylistInfo(url, {
      tool: ytDlp,
      cookiesFromBrowser: settings.cookiesFromBrowser,
      previewLimit: 25,
      ffmpegAvailable: Boolean(ffmpegPath)
    })
  })

  /**
   * The media sniffer: what a page has on it that can be downloaded. A video
   * page is refused here on purpose - yt-dlp owns those, and its format list is
   * a better answer than whatever the markup happens to contain.
   */
  ipcMain.handle('nazzel:sniff', async (_e, url: string) => {
    const target = String(url ?? '').trim()
    if (!/^https?:\/\//i.test(target)) {
      throw new Error('That does not look like a link (it should start with http or https)')
    }
    if (isVideoUrl(target)) {
      throw new Error(bi('الرابط ده صفحة فيديو — استخدم زرار Add video، مش صيّاد الميديا.', 'This is a video page — use the Add video button, not the media sniffer.'))
    }
    return sniffPage(target, { limit: 200 })
  })

  ipcMain.handle('nazzel:set-start-at', (_e, id: string, startAt: number | null) =>
    manager?.setStartAt(id, typeof startAt === 'number' ? startAt : null)
  )
  ipcMain.handle('nazzel:pause', (_e, id: string) => manager?.pause(id))
  ipcMain.handle('nazzel:resume', (_e, id: string) => manager?.resume(id))
  ipcMain.handle('nazzel:cancel', (_e, id: string) => manager?.cancel(id))
  ipcMain.handle('nazzel:retry', (_e, id: string) => manager?.resume(id))
  ipcMain.handle('nazzel:remove', (_e, id: string) => manager?.remove(id))
  ipcMain.handle('nazzel:clear-finished', () => manager?.clearFinished())
  ipcMain.handle('nazzel:retry-failed', () => manager?.retryAllFailed() ?? 0)
  ipcMain.handle('nazzel:pause-all', () => manager?.pauseAll() ?? 0)
  ipcMain.handle('nazzel:resume-all', () => manager?.resumeAll() ?? 0)

  /**
   * Free bytes on the device the downloads are saved to, so the window can say
   * it before a download fills it. A device that will not answer says null
   * rather than a guess.
   */
  ipcMain.handle('nazzel:disk-space', async () => {
    try {
      const stats = await fs.promises.statfs(settings.downloadDir)
      const free = Number(stats.bavail) * Number(stats.bsize)
      return Number.isFinite(free) ? free : null
    } catch {
      return null
    }
  })
  ipcMain.handle('nazzel:transcribe-again', (_e, id: string) => manager?.transcribeAgain(id))

  /**
   * Show a finished download in its folder. It used to do nothing at all when
   * the file was not where the queue said it was, which reads as a dead button,
   * so every outcome now comes back to the window to be said out loud.
   */
  ipcMain.handle('nazzel:reveal', async (_e, id: string) => {
    const job = manager?.get(id)
    const file = job?.filePath
    if (!file) return { ok: false, reason: 'الملف ده مش محفوظ على الجهاز لسه' }
    if (fs.existsSync(file)) {
      // Windows and macOS can highlight the file itself. On Linux Electron's
      // showItemInFolder shells out to xdg-open with the wrong directory, so the
      // folder is opened explicitly there instead.
      if (process.platform === 'win32' || process.platform === 'darwin') {
        shell.showItemInFolder(file)
        return { ok: true }
      }
      const error = await shell.openPath(path.dirname(file))
      return error ? { ok: false, reason: error } : { ok: true }
    }
    const folder = path.dirname(file)
    if (fs.existsSync(folder)) {
      const error = await shell.openPath(folder)
      if (error) return { ok: false, reason: error }
      return { ok: false, reason: 'الملف نفسه مش موجود في مكانه — فتحت الفولدر بتاعه' }
    }
    return { ok: false, reason: 'مش لاقي الملف ولا الفولدر — يمكن اتنقلوا أو اتمسحوا' }
  })

  ipcMain.handle('nazzel:open-file', async (_e, id: string) => {
    const job = manager?.get(id)
    if (!job?.filePath) return { ok: false, reason: 'الملف ده مش محفوظ على الجهاز لسه' }
    if (!fs.existsSync(job.filePath)) return { ok: false, reason: 'الملف مش موجود في مكانه' }
    const error = await shell.openPath(job.filePath)
    return error ? { ok: false, reason: error } : { ok: true }
  })

  ipcMain.handle('nazzel:open-folder', async () => {
    // The folder can be gone if it was on a drive that is no longer there.
    if (!fs.existsSync(settings.downloadDir)) {
      return { ok: false, reason: bi('فولدر التحميلات مش موجود — يمكن يكون على درايف مش موصول.', 'The download folder is not there — it may be on a drive that is not connected.') }
    }
    const error = await shell.openPath(settings.downloadDir)
    return error ? { ok: false, reason: error } : { ok: true }
  })

  ipcMain.handle('nazzel:choose-folder', async () => {
    const result = await dialog.showOpenDialog({
      title: bi('اختار مكان حفظ التحميلات', 'Choose where Nazzel saves downloads'),
      defaultPath: settings.downloadDir,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return settings.downloadDir
    settings = normalizeSettings({ ...settings, downloadDir: result.filePaths[0] })
    saveSettings(settingsPath(), settings)
    manager?.setSettings(settings)
    broadcast('nazzel:settings', settings)
    return settings.downloadDir
  })

  /**
   * Save the settings and the queue as one file, wherever the person chooses.
   * A backup that picks its own path is one nobody can find again.
   */
  ipcMain.handle('nazzel:backup-export', async () => {
    const stamp = new Date().toISOString().slice(0, 10)
    const result = await dialog.showSaveDialog({
      title: bi('احفظ نسخة احتياطية من الإعدادات والقائمة', 'Save a backup of the settings and the queue'),
      defaultPath: path.join(app.getPath('documents'), `nazzel-backup-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return { ok: false, canceled: true }
    try {
      const backup = makeBackup(settings, manager?.list() ?? [], app.getVersion())
      fs.writeFileSync(result.filePath, JSON.stringify(backup, null, 2), 'utf8')
      return { ok: true, path: result.filePath, jobs: backup.jobs.length }
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    }
  })

  /**
   * Read a backup back in. Nothing is deleted: a link that is already queued is
   * counted and skipped, so importing the same file twice changes nothing.
   */
  ipcMain.handle('nazzel:backup-import', async () => {
    const result = await dialog.showOpenDialog({
      title: bi('اختار نسخة احتياطية', 'Choose a backup'),
      defaultPath: app.getPath('documents'),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true }
    const file = result.filePaths[0]
    let text: string
    try {
      const stat = fs.statSync(file)
      if (stat.size > 64 * 1024 * 1024) {
        return { ok: false, reason: bi('الملف ده كبير أوي على نسخة احتياطية.', 'That file is far too big to be a backup.') }
      }
      text = fs.readFileSync(file, 'utf8')
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    }
    const parsed = parseBackup(text)
    if (!parsed.ok) return { ok: false, reason: parsed.reason }
    if (!manager) return { ok: false, reason: bi('قائمة التحميل لسه مش جاهزة.', 'The download queue is not ready yet.') }
    const existing = new Set(manager.list().map((job) => job.url))
    const merged = mergeImport({
      backup: parsed.backup,
      existingUrls: existing,
      current: settings,
      now: Date.now(),
      makeId: () => randomUUID()
    })
    const added = manager.adopt(merged.jobs)
    settings = merged.settings
    saveSettings(settingsPath(), settings)
    manager.setSettings(settings)
    applyClipboardSetting()
    broadcast('nazzel:settings', settings)
    updater?.setEnabled(settings.autoUpdate)
    void refreshTools()
    void restartBridge()
    return { ok: true, added, skipped: merged.skipped, path: file }
  })

  ipcMain.handle('nazzel:redownload', (_e, id: string) => manager?.redownload(id))

  ipcMain.handle('nazzel:update-settings', (_e, patch: Partial<Settings>) => {
    settings = normalizeSettings({ ...settings, ...patch })
    saveSettings(settingsPath(), settings)
    manager?.setSettings(settings)
    applyClipboardSetting()
    broadcast('nazzel:settings', settings)
    void refreshTools()
    void restartBridge()
    updater?.setEnabled(settings.autoUpdate)
    return settings
  })

  ipcMain.handle('nazzel:update-check', async () => {
    const status = await updater?.check()
    return status ?? { enabled: false, state: 'disabled', error: null }
  })

  ipcMain.handle('nazzel:update-install', () => updater?.install() ?? { ok: false, reason: 'The updater is not ready' })

  ipcMain.handle('nazzel:extension-folder', () => extensionFolder ?? {
    path: installedExtensionDir(),
    exists: false,
    files: 0,
    error: 'The extension has not been prepared yet'
  })

  // A browser refuses its own internal pages when they arrive as an external
  // navigation, so this is best effort: it reports that it asked, not that the
  // page opened. The steps in Settings are the part that always works.
  // The About dialog's two links. Only these open, and they open in the real
  // browser - never inside the app window.
  ipcMain.handle('nazzel:open-url', async (_e, url: string) => {
    if (!ABOUT_LINKS.has(url)) return { ok: false, error: 'That link is not one of the app own links' }
    try {
      await shell.openExternal(url)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('nazzel:open-extensions-page', async (_e, browser: 'edge' | 'chrome') => {
    const url = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions'
    try {
      await shell.openExternal(url)
      return { asked: true, url }
    } catch (err) {
      return { asked: false, url, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('nazzel:new-bridge-token', async () => {
    settings = normalizeSettings({ ...settings, bridgeToken: newBridgeToken() })
    saveSettings(settingsPath(), settings)
    broadcast('nazzel:settings', settings)
    await restartBridge()
    return settings
  })

  ipcMain.handle('nazzel:install-tool', async (_e, tool: InstallableTool) => {
    const progress = (received: number, total: number | null) =>
      broadcast('nazzel:tool-progress', { tool, received, total })
    try {
      if (tool === 'ytdlp') await installYtDlp(toolsDir(), progress)
      else if (tool === 'ytdlp-newest') await installYtDlpNewest(toolsDir(), progress)
      else if (tool === 'whisper') await installWhisper(toolsDir(), modelsDir(), settings.transcribeModel, progress)
      else await installFfmpeg(toolsDir(), progress)
      await refreshTools()
      broadcast('nazzel:tools', toolState())
      return { ok: true, tools: toolState() }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), tools: toolState() }
    }
  })

  ipcMain.handle('nazzel:refresh-tools', async () => {
    await refreshTools()
    broadcast('nazzel:tools', toolState())
    return toolState()
  })
}

/**
 * A portable build keeps its settings, queue and downloaded tools beside the
 * .exe, so a USB stick carries the whole app and the machine keeps nothing.
 * This has to happen before anything reads a path.
 */
const portableDir = portableDataDir(process.env)
if (portableDir) {
  try {
    fs.mkdirSync(portableDir, { recursive: true })
    app.setPath('userData', portableDir)
  } catch {
    /* a read-only stick falls back to the normal per-user folder */
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    // Light is the default for a fresh install; the renderer's stored choice wins later.
    nativeTheme.themeSource = process.env['NAZZEL_THEME'] === 'dark' ? 'dark' : 'light'
    settings = loadSettings(settingsPath())
    manager = new DownloadManager(settings, { ytdlp: null, ffmpeg: null, whisper: null }, app.getPath('userData'))
    manager.on('jobs', (jobs) => broadcast('nazzel:jobs', jobs))
    manager.on('log', (entry) => broadcast('nazzel:log', entry))
    await refreshTools()
    registerIpc()
    createWindow()
    extensionFolder = materializeExtension({
      sourceDir: bundledExtensionDir(),
      targetDir: installedExtensionDir(),
      version: app.getVersion()
    })
    await restartBridge()
    applyClipboardSetting()
    startUpdater()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('will-quit', () => {
    clipboardWatcher?.stop()
    clipboardWatcher = null
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    manager?.shutdown()
    void bridge?.close()
    bridge = null
  })
}
