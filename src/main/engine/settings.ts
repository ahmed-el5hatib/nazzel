import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { Settings } from './types.js'

export function defaultDownloadDir(): string {
  const home = os.homedir()
  for (const candidate of [path.join(home, 'Downloads'), home]) {
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate
    } catch {
      /* keep looking */
    }
  }
  return process.cwd()
}

export function defaultSettings(): Settings {
  return {
    downloadDir: defaultDownloadDir(),
    connections: 8,
    maxConcurrent: 2,
    ytdlpPath: null,
    ffmpegPath: null,
    cookiesFromBrowser: null
  }
}

export function loadSettings(file: string): Settings {
  const base = defaultSettings()
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Settings>
    return normalizeSettings({ ...base, ...parsed })
  } catch {
    return base
  }
}

export function normalizeSettings(input: Settings): Settings {
  const connections = Number.isFinite(input.connections) ? Math.round(input.connections) : 8
  const maxConcurrent = Number.isFinite(input.maxConcurrent) ? Math.round(input.maxConcurrent) : 2
  return {
    downloadDir: input.downloadDir || defaultDownloadDir(),
    connections: Math.min(16, Math.max(1, connections)),
    maxConcurrent: Math.min(5, Math.max(1, maxConcurrent)),
    ytdlpPath: input.ytdlpPath || null,
    ffmpegPath: input.ffmpegPath || null,
    cookiesFromBrowser: input.cookiesFromBrowser || null
  }
}

export function saveSettings(file: string, settings: Settings): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(settings, null, 2), 'utf8')
  } catch {
    /* settings are a convenience; a failed write must not break a download */
  }
}
