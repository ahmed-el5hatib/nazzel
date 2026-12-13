import type { Job, Settings, VideoInfo } from '../main/engine/types.js'
import type { PageMediaItem } from './page-media.js'
import type { PlaylistSummary } from './video-plan.js'

/** What the sniffer found on a page. */
export interface SniffResult {
  pageUrl: string
  finalUrl: string
  title: string | null
  contentType: string | null
  /** The link was one file rather than a page, so it is ready to queue as it is. */
  direct: PageMediaItem | null
  items: PageMediaItem[]
  /** The page was larger than the read cap; the list may be short. */
  truncated: boolean
}

export interface ToolState {
  ytdlp: { available: boolean; path: string | null; version: string | null; how: string | null }
  ffmpeg: { available: boolean; path: string | null }
  whisper: { available: boolean; path: string | null; model: string | null }
}

export interface BridgeStatus {
  running: boolean
  port: number
  error: string | null
}

export interface UpdateStatus {
  enabled: boolean
  state: 'disabled' | 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error'
  currentVersion: string
  version: string | null
  percent: number | null
  error: string | null
  checkedAt: number | null
}

export interface AppState {
  jobs: Job[]
  /** Set when this copy runs from a folder and keeps its data there. */
  portableDataDir: string | null
  settings: Settings
  tools: ToolState
  bridge: BridgeStatus
  update: UpdateStatus
  version: string
}

export interface AddInput {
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
  /** Produce an .srt and a .txt beside the file when the job finishes. */
  transcribe?: boolean
  /** A folder under the download directory, e.g. a course name. */
  folder?: string | null
  /** The page a sniffed link came from, sent as Referer. */
  referer?: string | null
}

export interface ToolProgress {
  tool: string
  received: number
  total: number | null
}

export type { Job, PageMediaItem, PlaylistSummary, Settings, VideoInfo }
