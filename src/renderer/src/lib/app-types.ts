import type { Job, Settings, VideoInfo } from '../../../main/engine/types'
import type { PlaylistSummary } from '../../../shared/video-plan'

export type { Job, PlaylistSummary, Settings, VideoInfo }

export interface ToolState {
  ytdlp: { available: boolean; path: string | null; version: string | null; how: string | null; unverified?: boolean }
  ffmpeg: { available: boolean; path: string | null; unverified?: boolean }
  whisper: { available: boolean; path: string | null; model: string | null; unverified?: boolean }
}

export interface ExtensionInfo {
  path: string
  exists: boolean
  files: number
  error: string | null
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
  portableDataDir: string | null
  settings: Settings
  tools: ToolState
  bridge: BridgeStatus
  update: UpdateStatus
  version: string
}

export interface NazzelBridge {
  initialTheme: 'light' | null
  initialUrl: string | null
}
