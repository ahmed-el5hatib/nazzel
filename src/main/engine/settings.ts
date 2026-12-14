import { normalizeRateLimits } from './rate-limit.js'
import { randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { Settings } from './types.js'
import { DEFAULT_TRANSCRIBE_MODEL, isTranscribeModel } from '../../shared/transcribe.js'

export const DEFAULT_BRIDGE_PORT = 47821

/** A token is a bearer secret; 24 random bytes is plenty and never leaves the machine. */
export function newBridgeToken(): string {
  return randomBytes(24).toString('hex')
}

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
    cookiesFromBrowser: null,
    bridgeEnabled: true,
    bridgePort: DEFAULT_BRIDGE_PORT,
    bridgeToken: newBridgeToken(),
    autoUpdate: true,
    clipboardWatch: false,
    playlistArchive: false,
    rateLimits: normalizeRateLimits(null),
    transcribeAfterDownload: false,
    transcribeModel: DEFAULT_TRANSCRIBE_MODEL,
    transcribeLanguage: null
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
    cookiesFromBrowser: input.cookiesFromBrowser || null,
    bridgeEnabled: input.bridgeEnabled !== false,
    playlistArchive: input.playlistArchive === true,
    bridgePort: normalizePort(input.bridgePort),
    bridgeToken: typeof input.bridgeToken === 'string' && input.bridgeToken.length >= 16 ? input.bridgeToken : newBridgeToken(),
    autoUpdate: input.autoUpdate !== false,
    clipboardWatch: input.clipboardWatch === true,
    rateLimits: normalizeRateLimits(input.rateLimits),
    transcribeAfterDownload: input.transcribeAfterDownload === true,
    transcribeModel: isTranscribeModel(input.transcribeModel) ? input.transcribeModel : DEFAULT_TRANSCRIBE_MODEL,
    transcribeLanguage: typeof input.transcribeLanguage === 'string' && /^[a-z]{2,3}$/i.test(input.transcribeLanguage)
      ? input.transcribeLanguage.toLowerCase()
      : null
  }
}

function normalizePort(value: unknown): number {
  const port = Number(value)
  if (!Number.isFinite(port)) return DEFAULT_BRIDGE_PORT
  const rounded = Math.round(port)
  return rounded >= 1024 && rounded <= 65535 ? rounded : DEFAULT_BRIDGE_PORT
}

export function saveSettings(file: string, settings: Settings): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(settings, null, 2), 'utf8')
  } catch {
    /* settings are a convenience; a failed write must not break a download */
  }
}
