import type { Job, Settings, VideoInfo } from '../main/engine/types.js'

export interface ToolState {
  ytdlp: { available: boolean; path: string | null; version: string | null; how: string | null }
  ffmpeg: { available: boolean; path: string | null }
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

export interface AddInput {
  url: string
  kind?: 'file' | 'video'
  selector?: string
  formatLabel?: string
  extractAudioTo?: 'mp3' | null
}

export interface ToolProgress {
  tool: string
  received: number
  total: number | null
}

export type { Job, Settings, VideoInfo }
