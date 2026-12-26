import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppState,
  Job,
  PlaylistSummary,
  Settings,
  SniffResult,
  ToolProgress,
  ToolState,
  VideoInfo
} from '../shared/ipc.js'

export type { AppState, ToolState }

const api = {
  /** Set at launch with NAZZEL_THEME=light, used for screenshots and demos. */
  initialTheme: process.env['NAZZEL_THEME'] === 'light' ? 'light' : null,
  /** Set at launch with NAZZEL_DEMO_URL to prefill the URL box for screenshots. */
  initialUrl: process.env['NAZZEL_DEMO_URL'] ?? null,
  state: (): Promise<AppState> => ipcRenderer.invoke('nazzel:state'),
  add: (input: {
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
    startAt?: number | null
    transcribe?: boolean
    folder?: string | null
    referer?: string | null
  }): Promise<Job> => ipcRenderer.invoke('nazzel:add', input),
  setStartAt: (id: string, startAt: number | null): Promise<Job | undefined> =>
    ipcRenderer.invoke('nazzel:set-start-at', id, startAt),
  listFormats: (url: string): Promise<VideoInfo> => ipcRenderer.invoke('nazzel:list-formats', url),
  listPlaylist: (url: string): Promise<PlaylistSummary> => ipcRenderer.invoke('nazzel:list-playlist', url),
  sniff: (url: string): Promise<SniffResult> => ipcRenderer.invoke('nazzel:sniff', url),
  pause: (id: string) => ipcRenderer.invoke('nazzel:pause', id),
  resume: (id: string) => ipcRenderer.invoke('nazzel:resume', id),
  cancel: (id: string) => ipcRenderer.invoke('nazzel:cancel', id),
  retry: (id: string) => ipcRenderer.invoke('nazzel:retry', id),
  remove: (id: string) => ipcRenderer.invoke('nazzel:remove', id),
  clearFinished: () => ipcRenderer.invoke('nazzel:clear-finished'),
  retryFailed: (): Promise<number> => ipcRenderer.invoke('nazzel:retry-failed'),
  pauseAll: (): Promise<number> => ipcRenderer.invoke('nazzel:pause-all'),
  resumeAll: (): Promise<number> => ipcRenderer.invoke('nazzel:resume-all'),
  diskSpace: (): Promise<number | null> => ipcRenderer.invoke('nazzel:disk-space'),
  redownload: (id: string): Promise<Job | undefined> => ipcRenderer.invoke('nazzel:redownload', id),
  exportBackup: (): Promise<{ ok: boolean; canceled?: boolean; path?: string; jobs?: number; reason?: string }> =>
    ipcRenderer.invoke('nazzel:backup-export'),
  importBackup: (): Promise<{ ok: boolean; canceled?: boolean; added?: number; skipped?: number; path?: string; reason?: string }> =>
    ipcRenderer.invoke('nazzel:backup-import'),
  transcribeAgain: (id: string) => ipcRenderer.invoke('nazzel:transcribe-again', id),
  reveal: (id: string): Promise<{ ok: boolean; reason?: string }> => ipcRenderer.invoke('nazzel:reveal', id),
  openFile: (id: string): Promise<{ ok: boolean; reason?: string }> => ipcRenderer.invoke('nazzel:open-file', id),
  openFolder: (): Promise<{ ok: boolean; reason?: string }> => ipcRenderer.invoke('nazzel:open-folder'),
  chooseFolder: (): Promise<string> => ipcRenderer.invoke('nazzel:choose-folder'),
  updateSettings: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('nazzel:update-settings', patch),
  installTool: (tool: 'ytdlp' | 'ytdlp-newest' | 'ffmpeg' | 'whisper') =>
    ipcRenderer.invoke('nazzel:install-tool', tool),
  newBridgeToken: (): Promise<Settings> => ipcRenderer.invoke('nazzel:new-bridge-token'),
  extensionFolder: (): Promise<{ path: string; exists: boolean; files: number; error: string | null }> =>
    ipcRenderer.invoke('nazzel:extension-folder'),
  updateCheck: (): Promise<{ enabled: boolean; state: string; error: string | null }> =>
    ipcRenderer.invoke('nazzel:update-check'),
  updateInstall: (): Promise<{ ok: boolean; reason?: string }> => ipcRenderer.invoke('nazzel:update-install'),
  onUpdate: (cb: (status: { enabled: boolean; state: string; version: string | null; percent: number | null; error: string | null; currentVersion: string; checkedAt: number | null }) => void) => {
    const listener = (_event: unknown, status: { enabled: boolean; state: string; version: string | null; percent: number | null; error: string | null; currentVersion: string; checkedAt: number | null }) => cb(status)
    ipcRenderer.on('nazzel:update', listener)
    return () => ipcRenderer.removeListener('nazzel:update', listener)
  },
  openUrl: (url: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('nazzel:open-url', url),
  openExtensionsPage: (browser: 'edge' | 'chrome'): Promise<{ asked: boolean; url: string; error?: string }> =>
    ipcRenderer.invoke('nazzel:open-extensions-page', browser),
  refreshTools: (): Promise<ToolState> => ipcRenderer.invoke('nazzel:refresh-tools'),
  onJobs: (cb: (jobs: Job[]) => void) => {
    const listener = (_event: unknown, jobs: Job[]) => cb(jobs)
    ipcRenderer.on('nazzel:jobs', listener)
    return () => ipcRenderer.removeListener('nazzel:jobs', listener)
  },
  onLog: (cb: (entry: { id: string; line: string }) => void) => {
    const listener = (_event: unknown, entry: { id: string; line: string }) => cb(entry)
    ipcRenderer.on('nazzel:log', listener)
    return () => ipcRenderer.removeListener('nazzel:log', listener)
  },
  onTools: (cb: (tools: ToolState) => void) => {
    const listener = (_event: unknown, tools: ToolState) => cb(tools)
    ipcRenderer.on('nazzel:tools', listener)
    return () => ipcRenderer.removeListener('nazzel:tools', listener)
  },
  onSettings: (cb: (settings: Settings) => void) => {
    const listener = (_event: unknown, settings: Settings) => cb(settings)
    ipcRenderer.on('nazzel:settings', listener)
    return () => ipcRenderer.removeListener('nazzel:settings', listener)
  },
  onBridge: (cb: (status: { running: boolean; port: number; error: string | null }) => void) => {
    const listener = (_event: unknown, status: { running: boolean; port: number; error: string | null }) => cb(status)
    ipcRenderer.on('nazzel:bridge', listener)
    return () => ipcRenderer.removeListener('nazzel:bridge', listener)
  },
  onToolProgress: (cb: (progress: ToolProgress) => void) => {
    const listener = (_event: unknown, progress: ToolProgress) => cb(progress)
    ipcRenderer.on('nazzel:tool-progress', listener)
    return () => ipcRenderer.removeListener('nazzel:tool-progress', listener)
  }
}

export type NazzelApi = typeof api

contextBridge.exposeInMainWorld('nazzel', api)
