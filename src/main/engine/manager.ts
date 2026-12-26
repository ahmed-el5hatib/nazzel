import { DownloadRateLimiter, normalizeRateLimits } from './rate-limit.js'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as fsp from 'node:fs/promises'
import * as path from 'node:path'
import { HttpDownload } from './http-download.js'
import { downloadVideo, friendlyVideoError, type YtDlpTool } from './ytdlp.js'
import { transcribeMedia } from './transcribe.js'
import { canTranscribe } from '../../shared/transcribe.js'
import { isVideoUrl } from '../../shared/video-hosts.js'
import type { DownloadPlan } from '../../shared/video-plan.js'
import type { Job, JobKind, ProgressUpdate, Settings } from './types.js'
import { friendlyFileError, hostOf } from './util.js'
import { bi } from '../../shared/i18n-error.js'
import { archiveNameFor, sanitizeFolderName } from '../../shared/names.js'
import { missingFileNote } from './backup.js'
import { zipFolder } from './zip.js'

export interface AddInput {
  url: string
  kind: JobKind
  selector?: string | null
  formatLabel?: string | null
  extractAudioTo?: 'mp3' | 'm4a' | null
  audioBitrateKbps?: number | null
  /** A playlist is only ever a playlist because the caller said so. */
  scope?: 'single' | 'playlist'
  playlistTitle?: string | null
  playlistCount?: number | null
  playlistItems?: number[] | null
  subtitleLangs?: string[] | null
  subtitleAuto?: boolean
  /** A label from the sender (the browser extension sends the page title). */
  title?: string | null
  /** Epoch ms. A future time holds the job until then; null starts it now. */
  startAt?: number | null
  /** Produce an .srt and a .txt beside the file when this job finishes. */
  transcribe?: boolean
  /** A folder under the download directory, already sanitised by the caller. */
  folder?: string | null
  /** A playlist that should end as one archive beside its folder instead of a folder. */
  archive?: boolean
  /** The page the link was found on, sent as Referer. */
  referer?: string | null
}

export interface ManagerTools {
  ytdlp: YtDlpTool | null
  ffmpeg: string | null
  /** whisper.cpp and the model it loads, both on this machine. */
  whisper: { path: string; modelPath: string } | null
}

interface Control {
  paused: boolean
  cancelRequested: boolean
  http?: HttpDownload
}

interface PersistedJob extends Job {}

/** Files next to a video that are not videos themselves. */
const SIDECAR = /\.(srt|vtt|ass|ssa|srv1|srv2|srv3|ttml|dfxp|json|part|ytdl|temp|html?|mhtml)$/i

const EMIT_INTERVAL_MS = 200
const PERSIST_INTERVAL_MS = 1000

/**
 * The download queue: owns every job, decides what runs, and reports changes
 * to whoever is listening (the window, in practice).
 */
/** The states a job can be in. Anything else is treated as a failure. */
const KNOWN_STATUS = new Set([
  'queued',
  'probing',
  'downloading',
  'paused',
  'processing',
  'completed',
  'error',
  'canceled'
])

export class DownloadManager extends EventEmitter {
  private jobs = new Map<string, Job>()
  private controls = new Map<string, Control>()
  /** Jobs whose partial files must go as soon as their task stops. */
  private discarding = new Set<string>()
  private settings: Settings
  private tools: ManagerTools
  private readonly statePath: string
  private emitTimer: NodeJS.Timeout | null = null
  private persistTimer: NodeJS.Timeout | null = null
  private stopped = false
  private readonly rateLimiter = new DownloadRateLimiter()
  private startTimer: NodeJS.Timeout | null = null

  constructor(settings: Settings, tools: ManagerTools, stateDir: string) {
    super()
    this.settings = settings
    this.rateLimiter.setLimits(normalizeRateLimits(settings.rateLimits))
    this.tools = tools
    this.statePath = path.join(stateDir, 'queue.json')
    this.restore()
    // Jobs restored from disk in a runnable state start as soon as the app is up.
    setTimeout(() => this.schedule(), 400)
  }

  setSettings(settings: Settings): void {
    this.settings = settings
    this.rateLimiter.setLimits(normalizeRateLimits(settings.rateLimits))
    this.schedule()
  }

  setTools(tools: ManagerTools): void {
    this.tools = tools
    this.emitJobs(true)
  }

  list(): Job[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  get(id: string): Job | undefined {
    return this.jobs.get(id)
  }

  /**
   * A job already holding this link and still on its way. Two copies of the same
   * 2 GB file is never what someone meant by pressing Add twice, and the
   * clipboard path has always refused the second one; this is the same rule in
   * one place so both routes agree.
   */
  activeWithUrl(url: string): Job | undefined {
    return this.list().find(
      (job) => job.url === url && ['queued', 'probing', 'downloading', 'paused', 'processing'].includes(job.status)
    )
  }

  activeCount(): number {
    return this.list().filter((job) =>
      ['probing', 'downloading', 'processing'].includes(job.status)
    ).length
  }

  add(input: AddInput): Job {
    const job: Job = {
      id: randomUUID(),
      url: input.url,
      kind: input.kind,
      status: 'queued',
      title: input.title?.trim() || titleFromUrl(input.url),
      host: hostOf(input.url),
      filePath: null,
      totalBytes: null,
      downloadedBytes: 0,
      speed: 0,
      etaSeconds: null,
      connections: this.settings.connections,
      formatId: input.selector ?? null,
      formatLabel: input.formatLabel ?? null,
      extractAudioTo: input.extractAudioTo ?? null,
      audioBitrateKbps: input.audioBitrateKbps ?? null,
      scope: input.scope === 'playlist' ? 'playlist' : 'single',
      playlistTitle: input.playlistTitle ?? null,
      playlistCount: input.playlistCount ?? null,
      playlistItems: input.playlistItems?.length ? [...input.playlistItems] : null,
      subtitleLangs: input.subtitleLangs?.length ? [...input.subtitleLangs] : null,
      subtitleAuto: Boolean(input.subtitleAuto),
      subtitleFiles: [],
      fileCount: 0,
      // A playlist gets a folder named after itself unless the caller named one:
      // the folder is what makes a playlist feel like one thing on disk, and the
      // name is derived from the title so a resumed run lands in the same place.
      folder:
        input.folder && input.folder.trim()
          ? sanitizeFolderName(input.folder.trim(), 'playlist')
          : input.scope === 'playlist' && input.playlistTitle
            ? sanitizeFolderName(input.playlistTitle)
            : null,
      archive: input.scope === 'playlist' && input.archive === true,
      mediaFiles: [],
      referer: input.referer && /^https?:\/\//i.test(input.referer) ? input.referer : null,
      // A caller that says nothing - the clipboard watcher, the browser
      // extension - follows the Settings switch, so "transcribe every finished
      // download" means every download and not only the ones added by hand.
      transcribe: input.transcribe === undefined ? this.settings.transcribeAfterDownload : input.transcribe,
      transcriptFiles: [],
      transcriptWarning: null,
      error: null,
      alreadyDownloaded: false,
      note: null,
      createdAt: Date.now(),
      startAt: typeof input.startAt === 'number' && Number.isFinite(input.startAt) && input.startAt > Date.now() ? input.startAt : null,
      finishedAt: null,
      resumable: input.kind === 'file'
    }
    this.jobs.set(job.id, job)
    this.emitJobs(true)
    this.schedule()
    return job
  }

  pause(id: string): void {
    const job = this.jobs.get(id)
    const control = this.controls.get(id)
    if (!job) return
    if (control) {
      control.paused = true
      control.http?.pause()
    } else if (job.status === 'queued') {
      job.status = 'paused'
    }
    this.emitJobs(true)
  }

  resume(id: string): void {
    const job = this.jobs.get(id)
    if (!job) return
    if (['paused', 'error', 'canceled'].includes(job.status)) {
      job.status = 'queued'
      job.error = null
      job.note = null
      job.speed = 0
      this.emitJobs(true)
      this.schedule()
    }
  }

  cancel(id: string): void {
    const job = this.jobs.get(id)
    if (!job) return
    const control = this.controls.get(id)
    if (control) {
      control.cancelRequested = true
      control.http?.cancel()
    } else if (['queued', 'paused', 'error'].includes(job.status)) {
      job.status = 'canceled'
      job.speed = 0
      job.finishedAt = Date.now()
      this.emitJobs(true)
    }
  }

  remove(id: string): void {
    const job = this.jobs.get(id)
    if (!job) return
    if (['downloading', 'probing', 'processing'].includes(job.status)) {
      // Stop the transfer first, then let its task clean up after itself: the
      // file handles are still open, so deleting the partial here would race
      // the writer.
      this.discarding.add(id)
      this.cancel(id)
    } else {
      // Paused, queued, failed, finished: nothing is writing, so the leftovers
      // can go straight away.
      void this.discardPartials(job)
    }
    this.jobs.delete(id)
    this.emitJobs(true)
  }

  /**
   * A removed job must not leave a half-file behind. The names are derived from
   * the job's own title, which is what both engines name their partials after:
   * `.nzlpart`/`.nzlpart.json` for the HTTP engine, `.part`/`.ytdl` for yt-dlp.
   */
  private async discardPartials(job: Job): Promise<void> {
    const stem = path.basename(job.title || '').replace(/[\\/:*?"<>|]/g, '_').trim()
    if (!stem) return
    const suffixes = ['.nzlpart', '.nzlpart.json', '.part', '.ytdl', '.temp']
    // A job saved into a course folder leaves its partial files in that folder,
    // not in the download directory, so both are swept.
    const dirs = [...new Set([this.destination(job), this.settings.downloadDir])]
    for (const dir of dirs) {
      let entries: string[] = []
      try {
        entries = await fsp.readdir(dir)
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.startsWith(stem)) continue
        const rest = entry.slice(stem.length)
        const isPartial =
          suffixes.some((suffix) => rest.endsWith(suffix)) || /\.part-Frag\d+/.test(rest)
        if (!isPartial) continue
        try {
          await fsp.rm(path.join(dir, entry), { force: true })
          this.emit('log', { id: job.id, line: `removed partial ${entry}` })
        } catch {
          /* a locked file is not worth failing the removal over */
        }
      }
    }
  }

  /**
   * Every row that failed or was stopped goes back in the queue at once.
   *
   * A network that drops takes a whole batch with it: five rows that were
   * downloading all fail together, and pressing play on each one is busywork.
   * Nothing is thrown away here - the jobs keep their links, their folders and
   * their options, and a row that is already moving is left alone.
   */
  retryAllFailed(): number {
    let count = 0
    for (const job of this.list()) {
      if (job.status !== 'error' && job.status !== 'canceled') continue
      job.status = 'queued'
      job.error = null
      job.note = null
      job.speed = 0
      job.etaSeconds = null
      job.finishedAt = null
      count++
    }
    if (count > 0) {
      this.emitJobs(true)
      this.schedule()
    }
    return count
  }

  /**
   * Stop everything that is moving, keeping every partial file.
   *
   * A waiting row is marked paused too, so the queue does not start the next
   * one the moment a slot frees up - which is what pausing one row at a time
   * used to do, one after another, all evening.
   */
  pauseAll(): number {
    let count = 0
    for (const job of this.list()) {
      if (job.status === 'queued') {
        job.status = 'paused'
        count++
        continue
      }
      if (!['downloading', 'probing', 'processing'].includes(job.status)) continue
      const control = this.controls.get(job.id)
      if (!control) continue
      control.paused = true
      control.http?.pause()
      count++
    }
    if (count > 0) this.emitJobs(true)
    return count
  }

  /** Put back everything that was paused, in one action. */
  resumeAll(): number {
    let count = 0
    for (const job of this.list()) {
      if (job.status !== 'paused') continue
      job.status = 'queued'
      job.error = null
      job.note = null
      job.speed = 0
      count++
    }
    if (count > 0) {
      this.emitJobs(true)
      this.schedule()
    }
    return count
  }

  clearFinished(): void {
    for (const job of this.list()) {
      if (['completed', 'canceled'].includes(job.status)) this.jobs.delete(job.id)
    }
    this.emitJobs(true)
  }

  /**
   * Take rows built somewhere else - a backup made on another machine - into
   * this queue. The rows arrive ready to run, with their own ids, so this only
   * puts them in, says so, and lets the queue pick them up.
   */
  adopt(jobs: Job[]): number {
    let added = 0
    for (const job of jobs) {
      if (!job?.id || this.jobs.has(job.id)) continue
      if (job.status === 'completed') {
        const saved = job.mediaFiles.length > 0 ? job.mediaFiles : job.filePath ? [job.filePath] : []
        const note = missingFileNote(saved)
        if (note) job.note = note
      }
      this.jobs.set(job.id, job)
      added++
    }
    if (added > 0) {
      this.emitJobs(true)
      this.schedule()
    }
    return added
  }

  /**
   * Fetch a finished link again, in the same row.
   *
   * The row is what someone is looking at when the file turns out to be gone -
   * deleted, moved, or on a drive that is not plugged in - so the row is what
   * goes back to work, with the folder, the quality and the transcript choice it
   * was given the first time. Only a finished or stopped row can do this: a job
   * that is still on its way is resumed, not started over.
   */
  redownload(id: string): Job | undefined {
    const job = this.jobs.get(id)
    if (!job) return undefined
    if (!['completed', 'canceled', 'error'].includes(job.status)) return undefined
    job.status = 'queued'
    job.downloadedBytes = 0
    job.totalBytes = null
    job.speed = 0
    job.etaSeconds = null
    job.error = null
    job.note = null
    job.filePath = null
    job.mediaFiles = []
    job.fileCount = 0
    job.subtitleFiles = []
    job.transcriptFiles = []
    job.transcriptWarning = null
    job.transcriptProgress = null
    job.alreadyDownloaded = false
    job.finishedAt = null
    job.startAt = null
    job.createdAt = Date.now()
    this.emitJobs(true)
    this.schedule()
    return job
  }

  shutdown(): void {
    this.stopped = true
    if (this.startTimer) {
      clearTimeout(this.startTimer)
      this.startTimer = null
    }
    for (const control of this.controls.values()) {
      control.paused = true
      control.http?.pause()
    }
    this.persistNow()
  }

  private schedule(): void {
    if (this.stopped) return
    const now = Date.now()
    // A job with a start time in the future waits, and one timer wakes the
    // queue when the earliest of them is due.
    const waiting = this.list().filter((job) => job.status === 'queued' && job.startAt && job.startAt > now)
    if (waiting.length > 0) {
      const soonest = Math.min(...waiting.map((job) => job.startAt as number))
      this.armStartTimer(soonest - now)
    } else if (this.startTimer) {
      clearTimeout(this.startTimer)
      this.startTimer = null
    }
    const running = this.activeCount()
    const limit = Math.max(1, this.settings.maxConcurrent)
    if (running >= limit) return
    const next = this.list()
      .filter((job) => job.status === 'queued' && (!job.startAt || job.startAt <= now))
      .sort((a, b) => a.createdAt - b.createdAt)[0]
    if (!next) return
    void this.run(next)
  }

  /** One wake-up for the next scheduled start, replaced whenever the queue changes. */
  private armStartTimer(delayMs: number): void {
    if (this.startTimer) clearTimeout(this.startTimer)
    const delay = Math.max(1, Math.min(delayMs, 60_000))
    this.startTimer = setTimeout(() => {
      this.startTimer = null
      this.emitJobs(true)
      this.schedule()
    }, delay)
    this.startTimer.unref?.()
  }

  /** Move a queued job's start time. A time in the past starts it at the next slot. */
  setStartAt(id: string, startAt: number | null): Job | undefined {
    const job = this.jobs.get(id)
    if (!job || job.status !== 'queued') return undefined
    job.startAt = typeof startAt === 'number' && Number.isFinite(startAt) && startAt > Date.now() ? startAt : null
    this.emitJobs(true)
    this.schedule()
    return job
  }

  private async run(job: Job): Promise<void> {
    const control: Control = { paused: false, cancelRequested: false }
    this.controls.set(job.id, control)
    job.error = null
    job.status = job.kind === 'video' ? 'processing' : 'probing'
    job.downloadedBytes = 0
    job.speed = 0
    this.emitJobs(true)

    try {
      if (job.kind === 'video') {
        await this.runVideo(job, control)
      } else {
        await this.runFile(job, control)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (control.cancelRequested) {
        job.status = 'canceled'
        job.finishedAt = Date.now()
      } else if (control.paused) {
        job.status = 'paused'
      } else if (/canceled/i.test(message)) {
        job.status = 'canceled'
        job.finishedAt = Date.now()
      } else {
        job.status = 'error'
        job.error = friendlyFileError(job.kind === 'video' ? friendlyVideoError(message) : message)
        job.finishedAt = Date.now()
        this.log(job.id, `error: ${message}`)
      }
      job.speed = 0
    } finally {
      this.controls.delete(job.id)
      if (this.discarding.delete(job.id)) await this.discardPartials(job)
      this.emitJobs(true)
      setTimeout(() => this.schedule(), 150)
    }
  }

  /**
   * The media files a run wrote into its folder, kept even when the run failed
   * afterwards. Subtitles and sidecar files are not part of the count.
   */
  private async rememberSavedFiles(
    job: Job,
    destDir: string,
    startedAt: number,
    before: Map<string, number>
  ): Promise<void> {
    let entries: string[] = []
    try {
      entries = await fsp.readdir(destDir)
    } catch {
      return
    }
    const saved: string[] = []
    for (const entry of entries) {
      if (SIDECAR.test(entry)) continue
      const full = path.join(destDir, entry)
      const was = before.get(full)
      if (was !== undefined && was <= startedAt) continue
      saved.push(full)
    }
    if (saved.length === 0) return
    job.mediaFiles = [...new Set([...job.mediaFiles, ...saved])]
  }

  /** Every file in a folder with its modification time, for comparing after a run. */
  private async snapshotMtimes(dir: string): Promise<Map<string, number>> {
    const map = new Map<string, number>()
    let entries: string[] = []
    try {
      entries = await fsp.readdir(dir)
    } catch {
      return map
    }
    for (const entry of entries) {
      const full = path.join(dir, entry)
      try {
        map.set(full, (await fsp.stat(full)).mtimeMs)
      } catch {
        /* a file that vanished between listing and reading is simply not there */
      }
    }
    return map
  }

  /** Where this job saves: the download folder, or a named folder inside it. */
  /**
   * Fold a finished playlist folder into one archive named after it.
   *
   * The folder is only removed once the archive is written and holds at least
   * as many entries as the download reported, so a failed or short archive
   * leaves the files where they are instead of replacing them with nothing.
   */
  private async archivePlaylist(job: Job, folderPath: string): Promise<void> {
    const target = path.join(this.settings.downloadDir, archiveNameFor(job.folder ?? path.basename(folderPath)))
    try {
      const result = zipFolder(folderPath, target)
      const expected = Math.max(job.fileCount, 1)
      if (result.entries < expected) {
        this.log(job.id, `archive kept the folder: ${result.entries} of ${expected} files`)
        return
      }
      await fs.promises.rm(folderPath, { recursive: true, force: true })
      job.folder = null
      job.filePath = target
      job.mediaFiles = [target]
      job.title = path.basename(target)
      this.log(job.id, `archived to ${target}`)
    } catch (err) {
      // The download itself succeeded; a folder that could not be archived is
      // still a finished download, so say so and leave the files alone.
      job.transcriptWarning = bi(
        'التنزيل خلص بس ماقدرناش نعمل الأرشيف. الملفات موجودة في الفولدر زي ما هي.',
        'The download finished but the archive could not be made. The files are in the folder as they are.'
      )
      this.log(job.id, `archive failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private destination(job: Job): string {
    return job.folder ? path.join(this.settings.downloadDir, job.folder) : this.settings.downloadDir
  }

  private async runFile(job: Job, control: Control): Promise<void> {
    const download = new HttpDownload({
      url: job.url,
      destDir: this.destination(job),
      headers: job.referer ? { Referer: job.referer } : undefined,
      connections: this.settings.connections,
      rejectHtml: isVideoUrl(job.url),
      rateLimiter: this.rateLimiter,
      onStart: (info) => {
        job.title = info.filename
        job.totalBytes = info.totalBytes
        job.resumable = info.resumable
        job.connections = this.settings.connections
        this.emitJobs(true)
      },
      onProgress: (update) => this.applyProgress(job, update),
      onLog: (line) => this.log(job.id, line)
    })
    control.http = download
    job.status = 'downloading'
    this.emitJobs(true)

    const outcome = await download.run()
    if (outcome.paused) {
      job.status = 'paused'
      job.speed = 0
      return
    }
    job.status = 'completed'
    job.filePath = outcome.filePath
    job.mediaFiles = [outcome.filePath]
    job.title = path.basename(outcome.filePath)
    job.totalBytes = outcome.totalBytes ?? job.downloadedBytes
    job.downloadedBytes = job.totalBytes ?? job.downloadedBytes
    job.speed = 0
    job.finishedAt = Date.now()
    this.log(job.id, `saved to ${outcome.filePath}`)
    await this.maybeTranscribe(job)
  }

  private async runVideo(job: Job, control: Control): Promise<void> {
    if (!this.tools.ytdlp) {
      throw new Error(
        bi(
          'yt-dlp مش موجود، والرابط ده صفحة فيديو مش ملف — مينفعش ينزل بالتحميل العادي. ثبّته من Settings (زرار Install جنب yt-dlp) وبعدين جرّب تاني.',
          'yt-dlp is not installed, and this link is a video page rather than a file, so the plain downloader cannot fetch it. Install it in Settings and try again.'
        )
      )
    }
    job.status = 'downloading'
    this.emitJobs(true)

    // What was already in the folder, and when. The library skips a file it
    // finds on disk without always saying so, so this is how the row can tell
    // "downloaded" from "was already there".
    const startedAt = Date.now()
    const destDir = this.destination(job)
    await fs.promises.mkdir(destDir, { recursive: true })
    const before = await this.snapshotMtimes(destDir)

    const plan: DownloadPlan = {
      scope: job.scope,
      items: job.scope === 'playlist' ? job.playlistItems : null,
      audio: job.extractAudioTo ? { format: job.extractAudioTo, bitrateKbps: job.audioBitrateKbps ?? 192 } : null,
      subtitles: job.subtitleLangs?.length
        ? { langs: job.subtitleLangs, includeAuto: job.subtitleAuto }
        : null
    }

    let result: Awaited<ReturnType<typeof downloadVideo>>
    try {
      result = await downloadVideo({
        url: job.url,
        destDir: this.destination(job),
        selector:
          job.formatId ??
          (job.extractAudioTo
            ? 'bestaudio/best'
            : job.scope === 'playlist'
              ? 'bestvideo*+bestaudio/best'
              : 'bestvideo*+bestaudio/best'),
        plan,
        tool: this.tools.ytdlp,
        ffmpegPath: this.tools.ffmpeg,
        cookiesFromBrowser: this.settings.cookiesFromBrowser,
        onProgress: (update) => this.applyProgress(job, update),
        onLog: (line) => this.log(job.id, line),
        shouldStop: () => control.paused || control.cancelRequested
      })
    } catch (err) {
      // A run that broke halfway still saved the videos it got to. Remember
      // them, so pressing retry counts the whole playlist instead of only the
      // part the second attempt fetched.
      await this.rememberSavedFiles(job, destDir, startedAt, before)
      throw err
    }

    if (result.stopped) {
      job.status = control.cancelRequested ? 'canceled' : 'paused'
      job.speed = 0
      job.finishedAt = control.cancelRequested ? Date.now() : null
      return
    }

    // A page can never be the result, at any layer.
    const mediaFiles = result.filePaths.filter((file) => !/\.(html?|mhtml)$/i.test(file))
    if (result.filePaths.length > 0 && mediaFiles.length === 0) {
      throw new Error(
        bi(
          'yt-dlp نزّل صفحة ويب بدل الفيديو. الفيديو ده غالباً محتاج كوكيز أو مش متاح من الشبكة دي.',
          'yt-dlp saved a web page instead of the video. It probably needs cookies, or is not available from this network.'
        )
      )
    }
    if (mediaFiles.length === 0) {
      throw new Error(bi('yt-dlp خلص من غير ما ينزّل أي ملف. جرّب تاني، ولو اتكرر شغّل "Use browser cookies".', 'yt-dlp finished without saving a file. Try again, and if it repeats turn on "Use browser cookies".'))
    }

    job.status = 'completed'
    // A retry runs in the same folder, so what an earlier attempt already saved
    // is still there and the library leaves it alone. Count it with this run:
    // a ten-video playlist that broke at seven must not read "three files" once
    // the retry brings the rest.
    const kept = job.mediaFiles.filter(
      (file) => path.dirname(file) === destDir && fs.existsSync(file) && !mediaFiles.includes(file)
    )
    const downloadedNow = mediaFiles.filter((file) => {
      const was = before.get(file)
      return was === undefined || was > startedAt
    })
    job.alreadyDownloaded = result.alreadyPresent || (downloadedNow.length === 0 && kept.length === 0)
    job.fileCount = mediaFiles.length + kept.length
    job.mediaFiles = [...kept, ...mediaFiles]
    job.filePath = mediaFiles[mediaFiles.length - 1]
    job.subtitleFiles = result.subtitleFiles
    if (job.scope === 'playlist' && job.playlistTitle) {
      job.title = job.playlistTitle
    } else {
      job.title = path.basename(job.filePath)
    }
    job.speed = 0
    // A finished job is done: yt-dlp's last progress line can carry a zero, and a
    // completed row that reads 0 of 220 MB is a lie about what happened.
    if (job.totalBytes) job.downloadedBytes = job.totalBytes
    job.finishedAt = Date.now()
    if (job.archive && job.folder) {
      await this.archivePlaylist(job, destDir)
    }
    this.log(job.id, `saved to ${job.filePath}`)
    if (result.subtitleFiles.length > 0) {
      this.log(job.id, `subtitles: ${result.subtitleFiles.map((file) => path.basename(file)).join(', ')}`)
    }
    await this.maybeTranscribe(job)
  }

  /**
   * The local transcript, run once the download itself is done. It happens on
   * this machine and never changes the outcome of the download: if whisper
   * fails the file is still saved and the row says what went wrong.
   */
  private async maybeTranscribe(job: Job): Promise<void> {
    if (!job.transcribe) return
    const media = job.mediaFiles.length > 0 ? job.mediaFiles : job.filePath ? [job.filePath] : []
    if (media.length === 0) return
    if (!media.some(canTranscribe)) {
      job.transcriptWarning = bi('الملف ده مش صوت ولا فيديو، فمفيش تفريغ يتعمل.', 'This file is not audio or video, so there is nothing to transcribe.')
      this.emitJobs(true)
      return
    }
    const present = media.filter((file) => fs.existsSync(file))
    if (present.length === 0) {
      job.transcriptWarning = bi(
        'الملف مش موجود في مكانه، فمفيش حاجة أفرّغها. يمكن اتنقل أو اتمسح.',
        'The file is not where the queue says it is, so there is nothing to transcribe. It may have been moved or deleted.'
      )
      this.emitJobs(true)
      return
    }
    if (present.length < media.length) {
      this.log(job.id, `${media.length - present.length} of ${media.length} files are no longer on disk`)
    }
    const whisper = this.tools.whisper
    if (!whisper) {
      job.transcriptWarning = bi('التفريغ محتاج whisper، ولسه مش متثبّت — ثبّته من Settings.', 'Transcription needs whisper, which is not installed yet — install it in Settings.')
      this.emitJobs(true)
      return
    }
    job.status = 'processing'
    job.transcriptProgress = null
    this.emitJobs(true)
    this.log(job.id, 'transcribing locally, nothing leaves this machine')
    const written: string[] = []
    let unreadable = 0
    try {
      for (const file of present.filter(canTranscribe)) {
        this.log(job.id, `transcribing ${path.basename(file)}`)
        const result = await transcribeMedia({
          mediaPath: file,
          ffmpegPath: this.tools.ffmpeg,
          whisperPath: whisper.path,
          modelPath: whisper.modelPath,
          language: this.settings.transcribeLanguage,
          onLog: (line) => this.log(job.id, line),
          // whisper reports its own percentage; the row shows it instead of
          // sitting on one sentence for however long a lecture takes.
          onProgress: (percent) => {
            job.transcriptProgress = percent
            this.emitJobs(false)
          }
        })
        written.push(result.srt, result.txt)
        if (result.degenerate) unreadable++
      }
      job.transcriptFiles = written
      job.transcriptWarning =
        unreadable > 0
          ? bi(
              `التفريغ طلع مكرر ومش مفهوم في ${unreadable} ملف — الصوت مش واضح، والملفات اللي طلعت مش تنفع.`,
              `The transcript came back as one repeated phrase in ${unreadable} file${unreadable === 1 ? '' : 's'} — the audio is not clear, and those files are not usable.`
            )
          : null
      this.log(job.id, `transcript: ${written.map((file) => path.basename(file)).join(', ')}`)
    } catch (err) {
      job.transcriptWarning = err instanceof Error ? err.message : String(err)
      job.transcriptFiles = written
      this.log(job.id, `transcript failed: ${job.transcriptWarning}`)
    } finally {
      job.status = 'completed'
      job.transcriptProgress = null
      this.emitJobs(true)
    }
  }

  /**
   * Run the transcript again for a finished job whose transcript was cut short
   * or came back unusable. The download is never repeated for this.
   */
  transcribeAgain(id: string): void {
    const job = this.jobs.get(id)
    if (!job || !job.filePath) return
    if (job.status !== 'completed') return
    job.transcribe = true
    job.transcriptWarning = null
    job.transcriptFiles = []
    void this.maybeTranscribe(job)
  }

  private applyProgress(job: Job, update: ProgressUpdate): void {
    // Never let a zero overwrite real progress for the same stream; a merge step
    // reports finished with no byte count and used to reset the row to nothing.
    if (update.downloaded > 0 || job.downloadedBytes === 0) {
      job.downloadedBytes = update.downloaded
    }
    if (update.total) job.totalBytes = update.total
    job.speed = update.speed
    job.etaSeconds = update.etaSeconds
    if (job.status !== 'downloading') job.status = 'downloading'
    this.emitJobs(false)
  }

  private log(id: string, line: string): void {
    this.emit('log', { id, line })
  }

  private emitJobs(immediate: boolean): void {
    if (immediate) {
      if (this.emitTimer) {
        clearTimeout(this.emitTimer)
        this.emitTimer = null
      }
      this.emit('jobs', this.list())
      this.persistSoon()
      return
    }
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      this.emit('jobs', this.list())
    }, EMIT_INTERVAL_MS)
    this.persistSoon()
  }

  private persistSoon(): void {
    if (this.persistTimer) return
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null
      this.persistNow()
    }, PERSIST_INTERVAL_MS)
  }

  /**
   * Write the queue beside itself and rename it into place.
   *
   * A plain write that is cut off - the process killed, the disk full, the
   * machine losing power - leaves a truncated file, and the next launch has no
   * queue at all. Writing a temporary file and renaming it means the queue on
   * disk is either the old one or the new one, never half of either.
   */
  private persistNow(): void {
    const temporary = `${this.statePath}.tmp`
    try {
      const payload = { version: 1, jobs: this.list().map(sanitizeJob) }
      fs.mkdirSync(path.dirname(this.statePath), { recursive: true })
      fs.writeFileSync(temporary, JSON.stringify(payload, null, 2), 'utf8')
      fs.renameSync(temporary, this.statePath)
    } catch {
      /* the queue file is a convenience */
      try {
        fs.unlinkSync(temporary)
      } catch {
        /* nothing was written */
      }
    }
  }

  private restore(): void {
    let raw: string
    try {
      raw = fs.readFileSync(this.statePath, 'utf8')
    } catch {
      return
    }
    try {
      const parsed = JSON.parse(raw) as { jobs?: PersistedJob[] }
      for (const job of parsed.jobs ?? []) {
        if (!job?.id || !job.url) continue
        const restored: Job = {
          ...job,
          startAt: typeof job.startAt === 'number' && Number.isFinite(job.startAt) && job.startAt > 0 ? job.startAt : null,
          extractAudioTo: job.extractAudioTo ?? null,
          audioBitrateKbps: job.audioBitrateKbps ?? null,
          scope: job.scope === 'playlist' ? 'playlist' : 'single',
          playlistTitle: job.playlistTitle ?? null,
          playlistCount: job.playlistCount ?? null,
          playlistItems: Array.isArray(job.playlistItems) ? job.playlistItems : null,
          subtitleLangs: Array.isArray(job.subtitleLangs) ? job.subtitleLangs : null,
          subtitleAuto: Boolean(job.subtitleAuto),
          subtitleFiles: Array.isArray(job.subtitleFiles) ? job.subtitleFiles : [],
          fileCount: typeof job.fileCount === 'number' ? job.fileCount : 0,
          folder: typeof job.folder === 'string' ? job.folder : null,
          archive: job.archive === true,
          mediaFiles: Array.isArray(job.mediaFiles) ? job.mediaFiles : [],
          referer: typeof job.referer === 'string' ? job.referer : null,
          alreadyDownloaded: job.alreadyDownloaded === true,
          note: typeof job.note === 'string' ? job.note : null,
          transcribe: job.transcribe === true,
          transcriptFiles: Array.isArray(job.transcriptFiles) ? job.transcriptFiles : [],
          transcriptWarning: typeof job.transcriptWarning === 'string' ? job.transcriptWarning : null,
          speed: 0,
          etaSeconds: null,
          // Anything that was mid-flight when the app closed is resumable, except
          // a job that was only transcribing: its download had already finished,
          // and resuming would fetch the whole file a second time.
          status: !KNOWN_STATUS.has(job.status)
            ? // A queue file from another version can name a state this build does
              // not have. Keep the job, show it as failed, never drop it silently.
              'error'
            : ['downloading', 'probing'].includes(job.status)
              ? 'paused'
              : job.status === 'processing'
                ? 'completed'
                : job.status
        }
        if (restored.status === 'paused') {
          // It stopped because the app closed, not because anyone asked it to.
          restored.note = bi(
            'التحميل اتوقف لما البرنامج اتقفل. اضغط تشغيل وهو يكمّل من المكان اللي وقف عنده.',
            'The download stopped when the app closed. Press play and it carries on from where it stopped.'
          )
        }
        if (job.status === 'processing' && restored.filePath && restored.transcriptFiles.length === 0) {
          restored.transcriptWarning = bi(
            'التفريغ اتقطع لما البرنامج اتقفل. الملف نفسه سليم — تقدر تجرّب التفريغ تاني من الصف.',
            'The transcript was interrupted when the app closed. The download itself is fine — you can run the transcript again from the row.'
          )
        }
        // 0.1.8 could save a finished job with zero bytes against a real size;
        // repair it on load so an upgraded queue is not carrying a wrong number.
        if (restored.status === 'completed' && !restored.downloadedBytes && restored.totalBytes) {
          restored.downloadedBytes = restored.totalBytes
        }
        // A finished row claims the file is on disk. If the folder was deleted,
        // or the file lives on a drive that is not plugged in, that claim is
        // wrong the moment the window opens, so the row says what it can see.
        if (restored.status === 'completed') {
          const saved = restored.mediaFiles.length > 0 ? restored.mediaFiles : restored.filePath ? [restored.filePath] : []
          const note = missingFileNote(saved)
          if (note) restored.note = note
        }
        this.jobs.set(restored.id, restored)
      }
    } catch {
      // A queue file that cannot be read is not thrown away. The next save
      // would overwrite it, and it may be the only copy of what someone had
      // queued, so it is moved aside where it can still be looked at.
      try {
        fs.renameSync(this.statePath, `${this.statePath}.broken-${Date.now()}`)
      } catch {
        /* nothing to keep */
      }
    }
  }
}

function sanitizeJob(job: Job): Job {
  return { ...job, speed: 0 }
}

function titleFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const base = path.posix.basename(parsed.pathname)
    if (base && base !== '/') return decodeURIComponent(base)
    return parsed.hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
