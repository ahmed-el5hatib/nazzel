import { isVideoUrl } from '../../shared/video-hosts.js'

/**
 * Extensions Nazzel can fetch as a plain file. A copied link only counts as a
 * download link when its path ends in one of these, because anything else is a
 * web page: copying a page address to send to someone must never put a job in
 * the queue.
 */
const FILE_EXTENSIONS = new Set([
  // installers and archives
  'exe', 'msi', 'msix', 'appx', 'dmg', 'pkg', 'deb', 'rpm', 'appimage', 'apk', 'iso', 'img',
  'zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab', 'jar', 'whl', 'crx',
  // documents
  'pdf', 'epub', 'mobi', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp',
  'csv', 'txt', 'rtf',
  // media
  'mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'm4v', 'mp3', 'm4a', 'flac', 'wav', 'ogg', 'opus',
  'srt', 'vtt', 'ass',
  // disk images and data
  'bin', 'dat', 'torrent', 'sqlite', 'db'
])

export interface DownloadLink {
  url: string
  /** The last path segment, already decoded, used for the notification. */
  fileName: string
  host: string
}

/**
 * Decide whether copied text is unambiguously a download link.
 *
 * Deliberately strict: the whole clipboard text must be the URL (no extra
 * words, no line breaks), the scheme must be http or https, and the path must
 * end in a file extension Nazzel can fetch. A video watch page is refused even
 * though the app can handle it, because a copied watch link is far more often
 * something to share than something to download.
 */
export function classifyDownloadLink(text: string | null | undefined): DownloadLink | null {
  if (!text) return null
  const raw = text.trim()
  if (!raw || raw.length > 2048) return null
  // Anything with whitespace inside is prose, a list, or a broken paste.
  if (/\s/.test(raw)) return null
  if (!/^https?:\/\//i.test(raw)) return null
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  const host = parsed.hostname
  const looksLikeHost = host.includes('.') || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
  if (!looksLikeHost) return null
  if (isVideoUrl(parsed.href)) return null
  const last = parsed.pathname.split('/').filter(Boolean).pop()
  if (!last) return null
  const dot = last.lastIndexOf('.')
  if (dot <= 0 || dot === last.length - 1) return null
  const ext = last.slice(dot + 1).toLowerCase()
  if (!FILE_EXTENSIONS.has(ext)) return null
  let fileName = last
  try {
    fileName = decodeURIComponent(last)
  } catch {
    /* keep the raw segment */
  }
  return { url: parsed.href, fileName, host }
}

export interface ClipboardWatcherOptions {
  /** Reads the current clipboard text. Injected so tests need no real clipboard. */
  read: () => string | Promise<string>
  /** Called once per new download link. */
  onLink: (link: DownloadLink) => void
  intervalMs?: number
  classify?: (text: string) => DownloadLink | null
  /** How many links to remember so the same one is never taken twice. */
  memoryLimit?: number
}

/**
 * Watches the clipboard while it is switched on.
 *
 * Nothing is stored: the last value read lives in memory only so an unchanged
 * clipboard is not re-read, and the set of already-taken links is capped and
 * dropped when the watcher stops. No clipboard text is written to disk or sent
 * anywhere.
 */
export class ClipboardWatcher {
  private timer: NodeJS.Timeout | null = null
  private polling = false
  private lastSeen: string | null = null
  private taken: string[] = []
  private readonly intervalMs: number
  private readonly memoryLimit: number
  private readonly classify: (text: string) => DownloadLink | null
  private readonly options: ClipboardWatcherOptions

  constructor(options: ClipboardWatcherOptions) {
    this.options = options
    this.intervalMs = Math.max(200, options.intervalMs ?? 700)
    this.memoryLimit = Math.max(1, options.memoryLimit ?? 100)
    this.classify = options.classify ?? classifyDownloadLink
  }

  get running(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.poll(), this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.lastSeen = null
    this.taken = []
  }

  /** One look at the clipboard. Public so tests can step it without timers. */
  async poll(): Promise<void> {
    if (this.polling) return
    this.polling = true
    let text = ''
    try {
      text = (await this.options.read()) ?? ''
    } catch {
      this.polling = false
      return
    }
    this.polling = false
    if (!text || text === this.lastSeen) return
    this.lastSeen = text
    const link = this.classify(text)
    if (!link) return
    if (this.taken.includes(link.url)) return
    this.taken.push(link.url)
    if (this.taken.length > this.memoryLimit) this.taken.shift()
    this.options.onLink(link)
  }

  /** True when this URL was already taken in this session. */
  hasTaken(url: string): boolean {
    return this.taken.includes(url)
  }
}
