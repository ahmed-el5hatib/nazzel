import { useState } from 'react'
import type { BridgeStatus, ExtensionInfo, Settings, UpdateStatus } from '../lib/app-types'
import type { ToolState } from '../lib/app-types'
import { bytes } from '../lib/format'
import { TRANSCRIBE_MODELS, type TranscribeModel } from '../../../shared/transcribe'
import { localize } from '../lib/i18n'

interface Props {
  settings: Settings
  tools: ToolState
  bridge: BridgeStatus
  extension: ExtensionInfo | null
  update: UpdateStatus | null
  onCheckUpdate: () => Promise<void>
  onInstallUpdate: () => Promise<void>
  onOpenExtensions: (browser: 'edge' | 'chrome') => Promise<{ asked: boolean; url: string; error?: string }>
  installing: { tool: string; received: number; total: number | null } | null
  onClose: () => void
  onSave: (patch: Partial<Settings>) => Promise<void>
  onChooseFolder: () => Promise<string>
  onNewToken: () => Promise<void>
  onInstall: (tool: 'ytdlp' | 'ffmpeg' | 'whisper') => Promise<void>
}

export default function SettingsDialog({
  settings,
  tools,
  bridge,
  extension,
  update,
  onCheckUpdate,
  onInstallUpdate,
  onOpenExtensions,
  installing,
  onClose,
  onSave,
  onChooseFolder,
  onNewToken,
  onInstall
}: Props) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copiedPath, setCopiedPath] = useState(false)
  const [hostCaps, setHostCaps] = useState(() => Object.entries(settings.rateLimits?.hostsKiBps ?? {}).map(([host, rate]) => `${host} ${rate}`).join('\n'))
  const [capError, setCapError] = useState('')
  const [openNote, setOpenNote] = useState<string | null>(null)

  async function save() {
    const hostsKiBps: Record<string, number> = Object.create(null)
    const lines = hostCaps.trim().split(/\r?\n/).filter((line) => line.trim())
    if (lines.length > 100) { setCapError('Enter no more than 100 host limits.'); return }
    for (const line of lines) {
      const m = line.trim().match(/^([a-z\d.-]+)\s+(\d+)$/i)
      const cap = m ? Number(m[2]) : 0
      const host = m?.[1].toLowerCase() ?? ''
      if (!m || !host || host.length > 253 || cap < 1 || cap > 1_000_000 || host in hostsKiBps) {
        setCapError('Use one exact hostname and its limit per line, for example cdn.example.com 512. No duplicate hosts.'); return
      }
      hostsKiBps[host] = cap
    }
    setCapError('')
    setSaving(true)
    try {
      await onSave({ ...draft, rateLimits: { globalKiBps: draft.rateLimits?.globalKiBps ?? 0, hostsKiBps } })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <h2>Settings</h2>
          <button className="icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </header>

        <div className="dialog-body">
          <div className="section-head">
            <h3>Download speed limits</h3>
            <span className="hint">Direct HTTP/HTTPS files only. Video downloads through yt-dlp are not capped.</span>
          </div>
          <label className="field">
            <span className="field-label">Global cap (KiB/s, 0 is unlimited)</span>
            <input type="number" min={0} max={1_000_000} step={1} value={draft.rateLimits?.globalKiBps ?? 0}
              onChange={(event) => setDraft({ ...draft, rateLimits: { globalKiBps: Math.max(0, Math.min(1_000_000, Math.floor(Number(event.target.value) || 0))), hostsKiBps: draft.rateLimits?.hostsKiBps ?? {} } })} />
          </label>
          <label className="field">
            <span className="field-label">Host caps (hostname and KiB/s, one per line)</span>
            <textarea className="bulk-links" rows={3} placeholder="cdn.example.com 512" spellCheck={false} value={hostCaps} onChange={(event) => setHostCaps(event.target.value)} />
          </label>
          {capError && <p className="inline-error" role="alert">{capError}</p>}

          <label className="field">
            <span className="field-label">Save downloads to</span>
            <div className="field-row">
              <input value={draft.downloadDir} readOnly />
              <button
                className="ghost"
                onClick={async () => {
                  const folder = await onChooseFolder()
                  setDraft({ ...draft, downloadDir: folder })
                }}
              >
                Browse…
              </button>
            </div>
          </label>

          <label className="field">
            <span className="field-label">
              Connections per download <span className="hint">{draft.connections} parallel ranges</span>
            </span>
            <input
              type="range"
              min={1}
              max={16}
              value={draft.connections}
              onChange={(event) => setDraft({ ...draft, connections: Number(event.target.value) })}
            />
          </label>

          <label className="field">
            <span className="field-label">
              Downloads at the same time <span className="hint">{draft.maxConcurrent}</span>
            </span>
            <input
              type="range"
              min={1}
              max={5}
              value={draft.maxConcurrent}
              onChange={(event) => setDraft({ ...draft, maxConcurrent: Number(event.target.value) })}
            />
          </label>

          <label className="field">
            <span className="field-label">
              Use browser cookies for YouTube{' '}
              <span className="hint">helps when YouTube asks you to confirm you are not a bot</span>
            </span>
            <select
              value={draft.cookiesFromBrowser ?? ''}
              onChange={(event) => setDraft({ ...draft, cookiesFromBrowser: event.target.value || null })}
            >
              <option value="">Off</option>
              <option value="chrome">Chrome</option>
              <option value="edge">Edge</option>
              <option value="firefox">Firefox</option>
              <option value="brave">Brave</option>
              <option value="opera">Opera</option>
            </select>
          </label>

          <div className="tool-card">
            <div>
              <div className="tool-name">Updates</div>
              <div className="tool-state">{updateLabel(update)}</div>
            </div>
            <div className="tool-actions">
              {update?.state === 'ready' ? (
                <button className="primary" onClick={() => void onInstallUpdate()}>
                  Restart and install
                </button>
              ) : (
                <button
                  className="ghost"
                  onClick={() => void onCheckUpdate()}
                  disabled={!draft.autoUpdate || update?.state === 'checking'}
                >
                  {update?.state === 'checking' ? 'Checking…' : 'Check now'}
                </button>
              )}
            </div>
          </div>

          <label className="switch">
            <input
              type="checkbox"
              checked={draft.autoUpdate}
              onChange={(event) => setDraft({ ...draft, autoUpdate: event.target.checked })}
            />
            <span>Look for updates on its own</span>
          </label>

          <label className="switch">
            <input
              type="checkbox"
              checked={draft.clipboardWatch}
              onChange={(event) => setDraft({ ...draft, clipboardWatch: event.target.checked })}
            />
            <span>Watch the clipboard for copied download links</span>
          </label>
          <div className="switch-hint">
            Off by default. Only an http or https link that ends in a file type Nazzel can fetch is
            taken, and it goes straight into the queue. Nothing else on the clipboard is read,
            kept or sent anywhere.
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">yt-dlp</div>
              <div className="tool-state">
                {tools.ytdlp.available
                  ? `${tools.ytdlp.version} · ${tools.ytdlp.how}`
                  : 'Not installed — needed for YouTube and other video sites'}
              </div>
            </div>
            <div className="tool-actions">
              {tools.ytdlp.available && (
                <button className="ghost" onClick={() => onInstall('ytdlp')} disabled={Boolean(installing)}>
                  {installing?.tool === 'ytdlp' ? progressLabel(installing) : 'Update'}
                </button>
              )}
              {!tools.ytdlp.available && (
                <button className="ghost" onClick={() => onInstall('ytdlp')} disabled={Boolean(installing)}>
                  {installing?.tool === 'ytdlp' ? progressLabel(installing) : 'Install'}
                </button>
              )}
            </div>
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">ffmpeg</div>
              <div className="tool-state">
                {tools.ffmpeg.available
                  ? 'Available — needed for 1080p+ and MP3'
                  : 'Not installed — video is limited to a single file (usually 720p) and no MP3'}
              </div>
            </div>
            {!tools.ffmpeg.available && (
              <button className="ghost" onClick={() => onInstall('ffmpeg')} disabled={Boolean(installing)}>
                {installing?.tool === 'ffmpeg' ? progressLabel(installing) : 'Install'}
              </button>
            )}
          </div>

          <div className="section-head">
            <h3>Local transcription</h3>
            <span className="hint">A transcript and an .srt beside every finished download</span>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={draft.transcribeAfterDownload}
              onChange={(event) => {
                setDraft({ ...draft, transcribeAfterDownload: event.target.checked })
                void onSave({ transcribeAfterDownload: event.target.checked })
              }}
            />
            Transcribe every finished download
          </label>
          <div className="hint">
            Runs on this machine with whisper.cpp. Nothing is uploaded anywhere, and the files land
            beside the download as name.srt and name.txt.
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">Model</div>
              <div className="tool-state">
                {TRANSCRIBE_MODELS.find((model) => model.id === draft.transcribeModel)?.note}
              </div>
            </div>
            <select
              className="format-select"
              value={draft.transcribeModel}
              onChange={(event) => {
                const model = event.target.value as TranscribeModel
                setDraft({ ...draft, transcribeModel: model })
                void onSave({ transcribeModel: model })
              }}
            >
              {TRANSCRIBE_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label} · {bytes(model.bytes)}
                </option>
              ))}
            </select>
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">whisper.cpp</div>
              <div className="tool-state">
                {tools.whisper.available
                  ? `Installed · ${tools.whisper.model} model`
                  : 'Not installed — needed for any transcript'}
              </div>
            </div>
            <button className="ghost" onClick={() => onInstall('whisper')} disabled={Boolean(installing)}>
              {installing?.tool === 'whisper' ? progressLabel(installing) : tools.whisper.available ? 'Update' : 'Install'}
            </button>
          </div>

          <div className="section-head">
            <h3>Browser extension</h3>
            <span className="hint">Send the page you are on straight to the queue</span>
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">Connection</div>
              <div className="tool-state">
                {bridge.running
                  ? `Listening on 127.0.0.1:${bridge.port} — this computer only`
                  : bridge.error
                    ? `Stopped: ${bridge.error}`
                    : 'Off — the extension cannot add downloads'}
              </div>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={draft.bridgeEnabled}
                onChange={(event) => setDraft({ ...draft, bridgeEnabled: event.target.checked })}
              />
              <span>Allow</span>
            </label>
          </div>

          <label className="field">
            <span className="field-label">
              Port <span className="hint">must match the extension's settings</span>
            </span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={draft.bridgePort}
              onChange={(event) => setDraft({ ...draft, bridgePort: Number(event.target.value) })}
            />
          </label>

          <label className="field">
            <span className="field-label">
              Token <span className="hint">the extension must send this with every request</span>
            </span>
            <div className="field-row">
              <input className="token" value={draft.bridgeToken} readOnly />
              <button
                className="ghost"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(draft.bridgeToken)
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 2000)
                  } catch {
                    /* clipboard can be refused; the field is selectable either way */
                  }
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </label>

          <div className="tool-card">
            <div>
              <div className="tool-name">Extension folder</div>
              <div className="tool-state">
                {extension?.exists
                  ? `${extension.files} files, installed with the app`
                  : extension?.error ?? 'Not available in this build'}
              </div>
              {extension?.exists && <div className="path-line">{extension.path}</div>}
            </div>
            <div className="tool-actions">
              <button
                className="ghost"
                disabled={!extension?.exists}
                onClick={async () => {
                  if (!extension) return
                  try {
                    await navigator.clipboard.writeText(extension.path)
                    setCopiedPath(true)
                    window.setTimeout(() => setCopiedPath(false), 2000)
                  } catch {
                    /* the path is selectable either way */
                  }
                }}
              >
                {copiedPath ? 'Copied' : 'Copy path'}
              </button>
            </div>
          </div>

          <div className="install-steps">
            <span className="hint">
              1. Open the extensions page and turn on Developer mode. 2. Load unpacked, and paste the
              path above.
            </span>
            <div className="step-actions">
              <button
                className="ghost"
                onClick={async () => {
                  const result = await onOpenExtensions('edge')
                  setOpenNote(
                    result.asked
                      ? `Asked Windows to open ${result.url}. If nothing opened, type it in the address bar.`
                      : `Could not open ${result.url}: ${result.error ?? 'unknown error'}. Type it in the address bar.`
                  )
                }}
              >
                Edge
              </button>
              <button
                className="ghost"
                onClick={async () => {
                  const result = await onOpenExtensions('chrome')
                  setOpenNote(
                    result.asked
                      ? `Asked Windows to open ${result.url}. If nothing opened, type it in the address bar.`
                      : `Could not open ${result.url}: ${result.error ?? 'unknown error'}. Type it in the address bar.`
                  )
                }}
              >
                Chrome
              </button>
              <button className="ghost" onClick={() => void onNewToken()}>
                New token
              </button>
            </div>
          </div>

          {openNote && <div className="hint open-note">{openNote}</div>}

        </div>

        <footer className="dialog-foot">
          <button className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </div>
    </div>
  )
}

function updateLabel(update: UpdateStatus | null): string {
  if (!update) return 'Not checked yet'
  switch (update.state) {
    case 'disabled':
      return 'Off — it will not look for a new version'
    case 'idle':
      return `You are on ${update.currentVersion}. It checks on its own every few hours.`
    case 'checking':
      return 'Looking for a new version…'
    case 'up-to-date':
      return `You are up to date (${update.currentVersion}).`
    case 'available':
      return `Version ${update.version} found — downloading…`
    case 'downloading':
      return `Downloading ${update.percent ?? 0}%`
    case 'ready':
      return `Version ${update.version} is downloaded and ready. It will not restart while a download is running.`
    case 'error':
      // The card is English, and engine messages carry both languages.
      return update.error ? localize(update.error, 'en') : 'Something went wrong while checking'
    default:
      return ''
  }
}

function progressLabel(installing: { received: number; total: number | null }): string {
  if (!installing.total) return bytes(installing.received)
  return `${Math.round((installing.received / installing.total) * 100)}%`
}
