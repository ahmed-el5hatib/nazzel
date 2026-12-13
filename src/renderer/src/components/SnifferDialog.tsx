import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PageMediaItem, SniffResult } from '../../../shared/ipc'
import { countByKind, type MediaKind } from '../../../shared/page-media'
import { SniffIcon } from './Icons'
import { localize, useI18n } from '../lib/i18n'

const KIND_ORDER: MediaKind[] = ['video', 'audio', 'image', 'pdf', 'document', 'archive']

const KIND_LABEL: Record<MediaKind, string> = {
  video: 'Video',
  audio: 'Audio',
  image: 'Images',
  pdf: 'PDF',
  document: 'Documents',
  archive: 'Archives and installers'
}

/** One row of something still reads as one, not as "1 documents". */
const KIND_ONE: Record<MediaKind, string> = {
  video: 'video',
  audio: 'audio',
  image: 'image',
  pdf: 'PDF',
  document: 'document',
  archive: 'archive or installer'
}

interface Props {
  /** Whatever was in the Add bar when the dialog was opened. */
  initialUrl: string
  onQueue: (items: PageMediaItem[], pageUrl: string) => Promise<void>
  onClose: () => void
}

/**
 * Everything a page offers, listed and chosen before anything is queued.
 *
 * The page is read once, when the dialog opens or the link changes, so a slow
 * site never blocks the Add bar and nothing is fetched without being asked for.
 */
export default function SnifferDialog({ initialUrl, onQueue, onClose }: Props) {
  const { lang, t } = useI18n()
  const [target, setTarget] = useState(initialUrl)
  const [result, setResult] = useState<SniffResult | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [queuing, setQueuing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const sniff = useCallback(async (url: string) => {
    const clean = url.trim()
    if (!clean) return
    setBusy(true)
    setError(null)
    setNote(null)
    setResult(null)
    setChosen([])
    try {
      const found = await window.nazzel.sniff(clean)
      setResult(found)
      // Everything is ticked to start with: the page was asked about because of
      // what is on it, and unticking two rows is less work than ticking ten.
      setChosen(found.items.map((item) => item.url))
    } catch (err) {
      setError(localize(err instanceof Error ? err.message : String(err), lang))
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (initialUrl.trim()) void sniff(initialUrl)
  }, [initialUrl, sniff])

  const items = useMemo(() => {
    if (!result) return [] as PageMediaItem[]
    if (result.direct) return [result.direct]
    return result.items
  }, [result])

  const counts = useMemo(() => countByKind(items), [items])
  const selected = useMemo(() => items.filter((item) => chosen.includes(item.url)), [items, chosen])
  const allChosen = items.length > 0 && selected.length === items.length

  function toggle(url: string) {
    setChosen((current) => (current.includes(url) ? current.filter((value) => value !== url) : [...current, url]))
  }

  async function queue() {
    if (!selected.length || queuing) return
    setQueuing(true)
    setError(null)
    setNote(null)
    try {
      await onQueue(selected, result?.finalUrl ?? target)
      setNote(`${selected.length} added to the queue`)
      setChosen([])
    } catch (err) {
      setError(localize(err instanceof Error ? err.message : String(err), lang))
    } finally {
      setQueuing(false)
    }
  }

  const summary = KIND_ORDER.filter((kind) => counts[kind] > 0)
    .map((kind) => `${counts[kind]} ${counts[kind] === 1 ? KIND_ONE[kind] : KIND_LABEL[kind].toLowerCase()}`)
    .join(' · ')

  return (
    <div
      className="overlay"
      onClick={() => {
        if (!busy && !queuing) onClose()
      }}
    >
      <div
        className="dialog wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sniffer-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="dialog-head">
          <h2 id="sniffer-title">
            <SniffIcon /> Media sniffer <span className="muted">· صيّاد الميديا</span>
          </h2>
          <button className="icon-btn" aria-label="Close" disabled={busy || queuing} onClick={onClose}>
            ×
          </button>
        </header>

        <div className="dialog-body">
          <form
            className="sniff-row"
            onSubmit={(event) => {
              event.preventDefault()
              void sniff(target)
            }}
          >
            <input
              className="url-input"
              value={target}
              spellCheck={false}
              autoFocus
              placeholder="Paste the page address"
              onChange={(event) => setTarget(event.target.value)}
            />
            <button className="primary small" type="submit" disabled={busy || !target.trim()}>
              {busy ? 'Reading…' : 'Read page'}
            </button>
          </form>

          <p className="muted">
            Nazzel reads the page and lists the files on it. Nothing is downloaded until you pick it.
          </p>

          {result && (
            <div className="sniff-summary">
              {result.title ? <strong className="sniff-page-title">{result.title}</strong> : null}
              <span className="muted">{summary || 'No files found'}</span>
            </div>
          )}

          {items.length > 0 && (
            <div className="sniff-actions">
              <label className="check">
                <input
                  type="checkbox"
                  checked={allChosen}
                  onChange={() => setChosen(allChosen ? [] : items.map((item) => item.url))}
                />
                Everything on the page
              </label>
              <span className="muted">
                {selected.length} of {items.length} chosen
              </span>
            </div>
          )}

          {items.length > 0 && (
            <ul className="sniff-list">
              {KIND_ORDER.filter((kind) => counts[kind] > 0).map((kind) => (
                <li key={kind} className="sniff-group">
                  <div className="sniff-group-head">
                    {KIND_LABEL[kind]} <span className="muted">{counts[kind]}</span>
                  </div>
                  <ul>
                    {items
                      .filter((item) => item.kind === kind)
                      .map((item) => (
                        <li key={item.url} className="sniff-item">
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={chosen.includes(item.url)}
                              onChange={() => toggle(item.url)}
                            />
                            <span className="sniff-name" title={item.url}>
                              {item.name}
                            </span>
                            {item.label && item.label !== item.name ? (
                              <span className="muted sniff-label">{item.label}</span>
                            ) : null}
                          </label>
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          {result && items.length === 0 && !busy && (
            <p className="inline-note">
              {t(
                'مفيش ملفات ظاهرة في الصفحة دي. يا إما مفيش حاجة تتنزّل فعلاً، يا إما الصفحة بتبني محتواها بالجافاسكريبت والروابط مش موجودة في الـHTML، يا إما محتاجة تسجيل دخول. جرّب لينك الملف نفسه لو معاك.',
                'No files showed up on this page. Either there is nothing to download, the page builds itself with JavaScript so the links never reach the HTML, or it needs a login. If you have the file link itself, use that.'
              )}
            </p>
          )}

          {result?.truncated && (
            <p className="muted">The page was very long, so only its first part was read.</p>
          )}

          {note && <p role="status">{note}</p>}
          {error && <p className="inline-error" role="alert">{error}</p>}
        </div>

        <div className="dialog-foot">
          <button className="ghost" onClick={onClose} disabled={queuing}>
            Close
          </button>
          <button className="primary" onClick={() => void queue()} disabled={queuing || selected.length === 0}>
            {queuing
              ? 'Queuing…'
              : selected.length === 0
                ? 'Queue'
                : `Queue ${selected.length} ${selected.length === 1 ? 'file' : 'files'}`}
          </button>
        </div>
      </div>
    </div>
  )
}
