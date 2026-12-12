import { useState } from 'react'
import type { Settings } from '../lib/app-types'
import type { ToolState } from '../lib/app-types'
import { bytes } from '../lib/format'

interface Props {
  settings: Settings
  tools: ToolState
  installing: { tool: string; received: number; total: number | null } | null
  onClose: () => void
  onSave: (patch: Partial<Settings>) => Promise<void>
  onChooseFolder: () => Promise<string>
  onInstall: (tool: 'ytdlp' | 'ffmpeg') => Promise<void>
}

export default function SettingsDialog({
  settings,
  tools,
  installing,
  onClose,
  onSave,
  onChooseFolder,
  onInstall
}: Props) {
  const [draft, setDraft] = useState<Settings>(settings)
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    try {
      await onSave(draft)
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

function progressLabel(installing: { received: number; total: number | null }): string {
  if (!installing.total) return bytes(installing.received)
  return `${Math.round((installing.received / installing.total) * 100)}%`
}
