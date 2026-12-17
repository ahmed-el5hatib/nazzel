import type { DownloadScope, PlaylistSummary, SubtitleTrack } from '../../shared/video-plan.js'
import type { TranscribeModel } from '../../shared/transcribe.js'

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
  /** Audio-only jobs: mp3 or m4a are re-encoded, null means the format list decided. */
  extractAudioTo: 'mp3' | 'm4a' | null
  audioBitrateKbps: number | null
  /** `single` never expands, even when the link carries a list id. */
  scope: DownloadScope
  playlistTitle: string | null
  playlistCount: number | null
  /** 1-based positions for a playlist; null or empty means the whole list. */
  playlistItems: number[] | null
  subtitleLangs: string[] | null
  subtitleAuto: boolean
  /** Subtitle files that landed next to the media. */
  subtitleFiles: string[]
  /** How many media files the job produced (a playlist produces several). */
  fileCount: number
  /** A folder under the download directory, e.g. a course name. Null is the root. */
  folder: string | null
  /** A playlist that finishes as one archive named after it. */
  archive?: boolean
  /** Every media file the job produced, so each can be transcribed. */
  mediaFiles: string[]
  /** The page a sniffed link came from, sent as Referer; many hosts refuse without it. */
  referer: string | null
  /** Produce an .srt and a .txt beside the file when this job finishes. */
  transcribe: boolean
  /** The transcript files that landed next to the media. */
  transcriptFiles: string[]
  /** Set when whisper looped on one phrase: the files exist but are not usable. */
  transcriptWarning: string | null
  /** whisper's own percentage while it works, null when it reports none. */
  transcriptProgress?: number | null
  error: string | null
  /** The file was already in the folder, so this job downloaded nothing. */
  alreadyDownloaded: boolean
  /** Something the row should say about this job that is not an error. */
  note: string | null
  createdAt: number
  /** When the job may start. null means as soon as there is room. */
  startAt: number | null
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
  /** Real tracks first, then automatic captions. */
  subtitles: SubtitleTrack[]
  /** Set when the link itself is a playlist or a channel. */
  playlist: PlaylistSummary | null
}

export interface ToolStatus {
  ytdlp: { available: boolean; path: string | null; version: string | null; how: string | null }
  ffmpeg: { available: boolean; path: string | null }
  whisper: { available: boolean; path: string | null; model: string | null }
}

export interface RateLimits {
  globalKiBps: number
  hostsKiBps: Record<string, number>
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
  /** Watch the clipboard for a copied download link. Off unless asked for. */
  clipboardWatch: boolean
  /** A finished playlist becomes one archive named after it, instead of a folder. */
  playlistArchive: boolean
  rateLimits: RateLimits
  /** Transcribe every finished download on this machine, with whisper.cpp. */
  transcribeAfterDownload: boolean
  transcribeModel: TranscribeModel
  /** A language code for whisper, or null to let it decide per file. */
  transcribeLanguage: string | null
}
