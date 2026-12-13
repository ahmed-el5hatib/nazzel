import { useMemo, useState } from 'react'
import { MAX_BULK_LINKS, parseBulkLinks } from '../../../shared/bulk-links'
import { useI18n } from '../lib/i18n'
import type { AddPayload } from './AddBar'

export default function BulkDialog({ onAdd, onClose }: { onAdd: (input: AddPayload) => Promise<void>; onClose: () => void }) {
  const { t } = useI18n()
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
    const queued = parsed.urls.length - failed.length
    setResult(
      failed.length
        ? t(
            `${queued} دخلوا الطابور، و${failed.length} مش عارفين نحطهم. اللينكات اللي فاضلة تحت هي دي بس.`,
            `${queued} queued, ${failed.length} could not be queued. Only those links are left below.`
          )
        : t(`${queued} دخلوا الطابور.`, `${queued} queued.`)
    )
    setBusy(false)
  }
  return (
    <div className="overlay" onClick={() => { if (!busy) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-title" onClick={(event) => event.stopPropagation()}>
        <header className="dialog-head">
          <h2 id="bulk-title">{t('كذا لينك مع بعض', 'Add multiple links')}</h2>
          <button className="icon-btn" aria-label={t('اقفل', 'Close')} disabled={busy} onClick={onClose}>×</button>
        </header>
        <div className="dialog-body">
          <label className="field">
            <span className="field-label">{t('لينكات الملفات', 'File links')}</span>
            <textarea autoFocus spellCheck={false} className="bulk-links" value={text} maxLength={64000} disabled={busy}
              onChange={(event) => { setText(event.target.value); setResult('') }}
              placeholder={'https://example.com/file.zip\nhttps://example.com/report.pdf'} />
          </label>
          <p className="muted">
            {t(
              'افصل لينكات الملفات اللي بتبدأ بـ HTTP أو HTTPS بسطر جديد أو مسافة. صفحات الفيديو وقوائم التشغيل مكانها شريط الإضافة الأساسي.',
              'Separate HTTP or HTTPS file links with new lines or spaces. Use the main Add bar for video sites and playlists.'
            )}
          </p>
          <p role="status">
            {t(
              `${parsed.urls.length} جاهز · ${parsed.duplicates} مكرر · ${parsed.invalid} مش صالح · ${parsed.videoPages} صفحة فيديو اتجاهلت`,
              `${parsed.urls.length} ready · ${parsed.duplicates} duplicate · ${parsed.invalid} invalid · ${parsed.videoPages} video page(s) skipped`
            )}
          </p>
          {parsed.urls.length > MAX_BULK_LINKS && (
            <p role="alert">
              {t(
                `قسّم القائمة على دفعات، ${MAX_BULK_LINKS} لينك أو أقل في المرة.`,
                `Split this list into batches of ${MAX_BULK_LINKS} links or fewer.`
              )}
            </p>
          )}
          {result && <p role="status">{result}</p>}
          <button className="primary" onClick={() => void submit()} disabled={busy || !parsed.urls.length || parsed.urls.length > MAX_BULK_LINKS}>
            {busy
              ? t('بيتحط في الطابور…', 'Queuing…')
              : parsed.urls.length === 1
                ? t('حط لينك واحد في الطابور', 'Queue 1 link')
                : t(`حط ${parsed.urls.length} لينك في الطابور`, `Queue ${parsed.urls.length} links`)}
          </button>
        </div>
      </div>
    </div>
  )
}
