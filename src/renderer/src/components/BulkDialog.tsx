import { useMemo, useState } from 'react'
import { MAX_BULK_LINKS, parseBulkLinks } from '../../../shared/bulk-links'
import type { AddPayload } from './AddBar'

export default function BulkDialog({ onAdd, onClose }: { onAdd: (input: AddPayload) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const parsed = useMemo(() => parseBulkLinks(text), [text])
  async function submit() {
    if (busy || !parsed.urls.length || parsed.urls.length > MAX_BULK_LINKS) return
    setBusy(true)
    const failed: string[] = []
    for (const url of parsed.urls) {
      try { await onAdd({ url, kind: 'file' }) } catch { failed.push(url) }
    }
    setText(failed.join('\n'))
    setResult(`${parsed.urls.length - failed.length} queued${failed.length ? `, ${failed.length} could not be queued. Only those links are left below.` : '.'}`)
    setBusy(false)
  }
  return (
    <div className="overlay" onClick={() => { if (!busy) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-title" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <h2 id="bulk-title">Add multiple links</h2>
          <button className="icon-btn" aria-label="Close" disabled={busy} onClick={onClose}>×</button>
        </header>
        <div className="dialog-body">
          <label className="field">
            <span className="field-label">File links</span>
            <textarea autoFocus spellCheck={false} className="bulk-links" value={text} maxLength={64000} disabled={busy}
              onChange={(event) => { setText(event.target.value); setResult('') }}
              placeholder={'https://example.com/file.zip\nhttps://example.com/report.pdf'} />
          </label>
          <p className="muted">Separate HTTP or HTTPS file links with new lines or spaces. Use the main Add bar for video sites and playlists.</p>
          <p role="status">{parsed.urls.length} ready · {parsed.duplicates} duplicate · {parsed.invalid} invalid · {parsed.videoPages} video page(s) skipped</p>
          {parsed.urls.length > MAX_BULK_LINKS && <p role="alert">Split this list into batches of {MAX_BULK_LINKS} links or fewer.</p>}
          {result && <p role="status">{result}</p>}
          <button className="primary" onClick={() => void submit()} disabled={busy || !parsed.urls.length || parsed.urls.length > MAX_BULK_LINKS}>
            {busy ? 'Queuing…' : `Queue ${parsed.urls.length} ${parsed.urls.length === 1 ? 'link' : 'links'}`}
          </button>
        </div>
      </div>
    </div>
  )
}
