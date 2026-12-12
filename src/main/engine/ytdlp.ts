import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { FormatOption, ProgressUpdate, VideoInfo } from './types.js'

export interface YtDlpTool {
  /** Executable to spawn, e.g. "yt-dlp" or "python3" */
  command: string
  /** Leading arguments, e.g. ["-m", "yt_dlp"] when running as a Python module */
  args: string[]
  /** Human readable description of how it was found */
  how: string
  version: string | null
  path: string | null
}

export interface ResolveOptions {
  configuredPath?: string | null
  /** Directory for downloaded helper binaries, e.g. <userData>/bin */
  toolsDir?: string | null
  /** Directory shipped with the app, e.g. <resources>/bin */
  bundledDir?: string | null
}

const WINDOWS = process.platform === 'win32'

function isExecutableFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile()
  } catch {
    return false
  }
}

function runQuiet(command: string, args: string[], timeoutMs = 15_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let child
    try {
      child = spawn(command, args, { windowsHide: true })
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: String(err) })
      return
    }
    const timer = setTimeout(() => {
      child.kill()
      resolve({ code: -1, stdout, stderr: `${stderr}\n(timed out)` })
    }, timeoutMs)
    child.stdout?.on('data', (d) => {
      stdout += d.toString()
    })
    child.stderr?.on('data', (d) => {
      stderr += d.toString()
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: String(err) })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

/**
 * Find a usable yt-dlp: an explicit setting, a copy Nazzel downloaded,
 * one bundled with the app, one on PATH, or the Python module.
 */
export async function resolveYtDlp(options: ResolveOptions = {}): Promise<YtDlpTool | null> {
  const exeName = WINDOWS ? 'yt-dlp.exe' : 'yt-dlp'
  const candidates: Array<{ command: string; args: string[]; how: string; path: string | null }> = []

  if (options.configuredPath) {
    candidates.push({ command: options.configuredPath, args: [], how: 'set in settings', path: options.configuredPath })
  }
  for (const dir of [options.toolsDir, options.bundledDir]) {
    if (!dir) continue
    const candidate = path.join(dir, exeName)
    if (isExecutableFile(candidate)) {
      candidates.push({ command: candidate, args: [], how: 'installed by Nazzel', path: candidate })
    }
  }
  candidates.push({ command: 'yt-dlp', args: [], how: 'on PATH', path: null })
  for (const python of WINDOWS ? ['python', 'py'] : ['python3', 'python']) {
    candidates.push({ command: python, args: ['-m', 'yt_dlp'], how: `Python module (${python})`, path: null })
  }

  for (const candidate of candidates) {
    const result = await runQuiet(candidate.command, [...candidate.args, '--version'])
    if (result.code === 0 && /\d{4}\.\d{2}\.\d{2}/.test(result.stdout)) {
      return {
        command: candidate.command,
        args: candidate.args,
        how: candidate.how,
        version: result.stdout.trim().split('\n')[0],
        path: candidate.path
      }
    }
  }
  return null
}

export function findFfmpeg(
  configuredPath?: string | null,
  toolsDir?: string | null,
  bundledDir?: string | null
): string | null {
  const exe = WINDOWS ? 'ffmpeg.exe' : 'ffmpeg'
  if (configuredPath && isExecutableFile(configuredPath)) return configuredPath
  for (const dir of [toolsDir, bundledDir]) {
    if (!dir) continue
    const candidate = path.join(dir, exe)
    if (isExecutableFile(candidate)) return candidate
  }
  const pathDirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  for (const dir of pathDirs) {
    const candidate = path.join(dir, exe)
    if (isExecutableFile(candidate)) return candidate
  }
  return null
}

interface RawFormat {
  format_id: string
  ext?: string
  height?: number | null
  width?: number | null
  fps?: number | null
  vcodec?: string
  acodec?: string
  abr?: number | null
  tbr?: number | null
  filesize?: number | null
  filesize_approx?: number | null
  format_note?: string
  protocol?: string
}

interface RawInfo {
  id: string
  title?: string
  uploader?: string
  duration?: number
  thumbnail?: string
  extractor_key?: string
  extractor?: string
  formats?: RawFormat[]
}

function sizeOf(format: RawFormat): number | null {
  return format.filesize ?? format.filesize_approx ?? null
}

function buildFormatOptions(info: RawInfo, hasFfmpeg: boolean): FormatOption[] {
  const formats = info.formats ?? []
  const videoFormats = formats.filter((f) => f.vcodec && f.vcodec !== 'none')
  const heights = [...new Set(videoFormats.map((f) => f.height ?? 0).filter((h) => h > 0))].sort((a, b) => b - a)
  const options: FormatOption[] = []

  if (hasFfmpeg) {
    options.push({
      selector: 'bestvideo*+bestaudio/best',
      label: 'Best quality',
      detail: heights.length ? `up to ${heights[0]}p, video and audio merged` : 'best video and audio, merged',
      kind: 'video',
      needsFfmpeg: true,
      approxBytes: null
    })
    for (const height of heights.filter((h) => [2160, 1440, 1080, 720, 480, 360].includes(h)).slice(0, 6)) {
      const best = videoFormats
        .filter((f) => (f.height ?? 0) <= height)
        .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0]
      options.push({
        selector: `bestvideo[height<=${height}]+bestaudio/best[height<=${height}]/best`,
        label: `${height}p`,
        detail: `mp4 video up to ${height}p, audio merged`,
        kind: 'video',
        needsFfmpeg: true,
        approxBytes: best ? sizeOf(best) : null
      })
    }
  } else {
    const progressive = videoFormats
      .filter((f) => f.acodec && f.acodec !== 'none')
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
    const top = progressive[0]
    options.push({
      selector: 'best[acodec!=none][vcodec!=none]/best',
      label: 'Best single file',
      detail: top?.height ? `up to ${top.height}p, no ffmpeg needed` : 'one file, no ffmpeg needed',
      kind: 'video',
      needsFfmpeg: false,
      approxBytes: top ? sizeOf(top) : null
    })
  }

  options.push({
    selector: 'bestaudio[ext=m4a]/bestaudio',
    label: 'Audio only (M4A)',
    detail: 'audio track, no re-encoding',
    kind: 'audio',
    needsFfmpeg: false,
    approxBytes: null
  })

  if (hasFfmpeg) {
    options.push({
      selector: 'bestaudio/best',
      label: 'Audio only (MP3)',
      detail: 'converted to MP3 192 kbps',
      kind: 'audio',
      needsFfmpeg: true,
      approxBytes: null
    })
  }

  // A few concrete streams, so a power user can pick an exact one.
  const concrete = formats
    .filter((f) => f.protocol !== 'mhtml' && (f.height ?? 0) > 0 && f.vcodec !== 'none')
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
    .slice(0, 6)
  for (const format of concrete) {
    options.push({
      selector: `${format.format_id}+bestaudio/${format.format_id}`,
      label: `${format.height}p ${format.ext ?? ''}`.trim(),
      detail: `format ${format.format_id}${format.fps ? ` · ${format.fps}fps` : ''}${format.format_note ? ` · ${format.format_note}` : ''}`,
      kind: 'video',
      needsFfmpeg: true,
      approxBytes: sizeOf(format)
    })
  }

  return options
}

export interface ListOptions {
  tool: YtDlpTool
  cookiesFromBrowser?: string | null
  timeoutMs?: number
}

/** Ask yt-dlp what a URL contains, without downloading anything. */
export async function listVideoInfo(url: string, options: ListOptions): Promise<VideoInfo> {
  const args = [
    ...options.tool.args,
    '--dump-single-json',
    '--no-playlist',
    '--no-warnings',
    '--no-progress',
    '--socket-timeout',
    '20'
  ]
  if (options.cookiesFromBrowser) args.push('--cookies-from-browser', options.cookiesFromBrowser)
  args.push(url)

  const result = await runQuiet(options.tool.command, args, options.timeoutMs ?? 90_000)
  if (result.code !== 0) {
    const message = cleanYtDlpError(result.stderr || result.stdout)
    throw new Error(message || 'yt-dlp could not read that link')
  }
  let info: RawInfo
  try {
    info = JSON.parse(result.stdout) as RawInfo
  } catch {
    throw new Error('yt-dlp returned something unexpected for that link')
  }
  const hasFfmpeg = Boolean(options.tool) && Boolean(findFfmpeg())
  return {
    id: info.id,
    title: info.title ?? 'Untitled',
    uploader: info.uploader ?? null,
    durationSeconds: info.duration ?? null,
    thumbnail: info.thumbnail ?? null,
    extractor: info.extractor_key ?? info.extractor ?? 'unknown',
    formats: buildFormatOptions(info, hasFfmpeg)
  }
}

/**
 * Turn a yt-dlp failure into something a person can act on, keeping the
 * original reason visible underneath.
 */
export function friendlyVideoError(message: string): string {
  const raw = message.trim()
  const lower = raw.toLowerCase()
  let hint = ''
  if (lower.includes('confirm you') && lower.includes('bot')) {
    hint =
      'يوتيوب طلب تأكيد إنك مش بوت. افتح Settings وشغّل "Use browser cookies" واختار المتصفح اللي مسجّل بيه، وبعدين جرّب تاني.'
  } else if (lower.includes('sign in') || lower.includes('login required')) {
    hint = 'الفيديو محتاج تسجيل دخول. شغّل "Use browser cookies" من Settings.'
  } else if (lower.includes('video unavailable') || lower.includes('private video')) {
    hint = 'الفيديو مش متاح (محذوف أو خاص).'
  } else if (lower.includes('is not a valid url') || lower.includes('unsupported url')) {
    hint = 'الرابط ده مش مدعوم كفيديو.'
  } else if (lower.includes('ffmpeg')) {
    hint = 'محتاج ffmpeg عشان يدمج الصوت مع الصورة. ثبّته من Settings.'
  }
  return hint ? `${hint}\n(${raw})` : raw
}

export function cleanYtDlpError(text: string): string {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const error = lines.find((line) => /^ERROR:/i.test(line))
  const chosen = error ?? lines[lines.length - 1] ?? ''
  return chosen
    .replace(/^ERROR:\s*/i, '')
    .replace(/\s*See\s+https?:\/\/\S+\s*$/i, '')
    .slice(0, 400)
}

export interface VideoDownloadOptions {
  url: string
  destDir: string
  selector: string
  extractAudioTo?: 'mp3' | null
  tool: YtDlpTool
  ffmpegPath?: string | null
  cookiesFromBrowser?: string | null
  onProgress?: (update: ProgressUpdate) => void
  onLog?: (line: string) => void
  /** Polled by the downloader; when true the child process is stopped. */
  shouldStop?: () => boolean
  onChild?: (child: import('node:child_process').ChildProcess) => void
}

export interface VideoDownloadResult {
  filePath: string | null
  stopped: boolean
}

export function downloadVideo(options: VideoDownloadOptions): Promise<VideoDownloadResult> {
  const { tool } = options
  const outputTemplate = path.join(options.destDir, '%(title).120B [%(id)s].%(ext)s')
  const args = [
    ...tool.args,
    '--no-playlist',
    '--newline',
    '--no-colors',
    '--no-warnings',
    '--no-simulate',
    '--windows-filenames',
    '--concurrent-fragments',
    '4',
    '--retries',
    '10',
    '--fragment-retries',
    '10',
    '--socket-timeout',
    '20',
    '-f',
    options.selector,
    '-o',
    outputTemplate,
    '--progress-template',
    'nazzel:%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s',
    '--print',
    'after_move:NAZZEL_FILE:%(filepath)s'
  ]
  if (options.ffmpegPath) args.push('--ffmpeg-location', options.ffmpegPath)
  if (options.extractAudioTo === 'mp3') {
    args.push('--extract-audio', '--audio-format', 'mp3', '--audio-quality', '192K')
  }
  if (options.cookiesFromBrowser) args.push('--cookies-from-browser', options.cookiesFromBrowser)
  args.push(options.url)

  return new Promise((resolve, reject) => {
    const child = spawn(tool.command, args, { windowsHide: true })
    options.onChild?.(child)
    let filePath: string | null = null
    let stopped = false
    let stderr = ''
    let stdoutBuffer = ''

    const stopPoll = setInterval(() => {
      if (options.shouldStop?.() && !stopped) {
        stopped = true
        child.kill('SIGTERM')
        setTimeout(() => {
          if (!child.killed) child.kill('SIGKILL')
        }, 3000)
      }
    }, 300)

    const handleLine = (line: string): void => {
      if (line.startsWith('nazzel:')) {
        const [status, downloaded, total, estimate, speed, eta] = line.slice(7).split('|')
        const totalBytes = Number(total) || Number(estimate) || null
        const downloadedBytes = Number(downloaded) || 0
        const speedBps = Number(speed) || 0
        options.onProgress?.({
          downloaded: downloadedBytes,
          total: totalBytes,
          speed: speedBps,
          etaSeconds: Number(eta) || null,
          connections: 1
        })
        if (status === 'finished') options.onLog?.('download complete, finishing up')
        return
      }
      if (line.startsWith('NAZZEL_FILE:')) {
        filePath = line.slice('NAZZEL_FILE:'.length).trim()
        return
      }
      if (line.startsWith('[download] Destination:')) {
        filePath = line.replace('[download] Destination:', '').trim()
        return
      }
      if (line.startsWith('[Merger]') || line.startsWith('[ExtractAudio]')) {
        options.onLog?.(line.trim())
        return
      }
      if (line.trim()) options.onLog?.(line.trim().slice(0, 300))
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString()
      const lines = stdoutBuffer.split(/\r?\n/)
      stdoutBuffer = lines.pop() ?? ''
      for (const line of lines) handleLine(line)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000)
    })

    child.on('error', (err) => {
      clearInterval(stopPoll)
      reject(new Error(`Could not run yt-dlp: ${err.message}`))
    })

    child.on('close', (code) => {
      clearInterval(stopPoll)
      if (stdoutBuffer) handleLine(stdoutBuffer)
      if (stopped) {
        resolve({ filePath, stopped: true })
        return
      }
      if (code === 0) {
        resolve({ filePath, stopped: false })
        return
      }
      reject(new Error(cleanYtDlpError(stderr) || `yt-dlp exited with code ${code}`))
    })
  })
}
