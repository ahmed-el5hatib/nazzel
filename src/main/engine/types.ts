export type JobKind = 'file' | 'video'

export type JobStatus =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'paused'
  | 'processing'
  | 'completed'
  | 'error'
  | 'canceled'

export interface Job {
  id: string
  url: string
  kind: JobKind
  status: JobStatus
  title: string
  host: string
  filePath: string | null
  totalBytes: number | null
  downloadedBytes: number
  speed: number
  etaSeconds: number | null
  connections: number
  formatId: string | null
  formatLabel: string | null
  extractAudioTo: 'mp3' | null
  error: string | null
  createdAt: number
  finishedAt: number | null
  resumable: boolean
}

export interface ProgressUpdate {
  downloaded: number
  total: number | null
  speed: number
  etaSeconds: number | null
  connections: number
}

export interface ProbeResult {
  finalUrl: string
  totalBytes: number | null
  ranges: boolean
  contentType: string | null
  filename: string | null
  etag: string | null
  lastModified: string | null
  contentEncoding: string | null
}

export interface FormatOption {
  /** yt-dlp format selector, e.g. "bestvideo[height<=1080]+bestaudio/best" */
  selector: string
  label: string
  detail: string
  kind: 'video' | 'audio'
  needsFfmpeg: boolean
  approxBytes: number | null
}

export interface VideoInfo {
  id: string
  title: string
  uploader: string | null
  durationSeconds: number | null
  thumbnail: string | null
  extractor: string
  formats: FormatOption[]
}

export interface ToolStatus {
  ytdlp: { available: boolean; path: string | null; version: string | null; how: string | null }
  ffmpeg: { available: boolean; path: string | null }
}

export interface Settings {
  downloadDir: string
  connections: number
  maxConcurrent: number
  ytdlpPath: string | null
  ffmpegPath: string | null
  cookiesFromBrowser: string | null
  /** Loopback bridge that the browser extension calls. */
  bridgeEnabled: boolean
  bridgePort: number
  bridgeToken: string
  /** Look for a new version on GitHub and offer it. */
  autoUpdate: boolean
}
