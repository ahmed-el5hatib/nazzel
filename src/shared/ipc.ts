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
  extractAudioTo?: 'mp3' | null
}

export interface ToolProgress {
  tool: string
  received: number
  total: number | null
}

export type { Job, Settings, VideoInfo }
