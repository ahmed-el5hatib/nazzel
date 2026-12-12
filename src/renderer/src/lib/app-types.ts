import type { Job, Settings, VideoInfo } from '../../../main/engine/types'
import type { PlaylistSummary } from '../../../shared/video-plan'

export type { Job, PlaylistSummary, Settings, VideoInfo }

export interface ToolState {
  ytdlp: { available: boolean; path: string | null; version: string | null; how: string | null }
  ffmpeg: { available: boolean; path: string | null }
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

export interface AppState {
  jobs: Job[]
  settings: Settings
  tools: ToolState
  bridge: BridgeStatus
  version: string
}

export interface NazzelBridge {
  initialTheme: 'light' | null
  initialUrl: string | null
}
