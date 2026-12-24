import { useState } from 'react'
import type { BridgeStatus, ExtensionInfo, Settings, UpdateStatus } from '../lib/app-types'
import type { ToolState } from '../lib/app-types'
import { bytes } from '../lib/format'
import { TRANSCRIBE_MODELS, type TranscribeModel } from '../../../shared/transcribe'
import { localize, useI18n } from '../lib/i18n'

/**
 * A Latin run inside an Arabic sentence, kept as one piece.
 *
 * Without the isolate the bidi algorithm reorders a token like "1080p+" around
 * the Arabic words on either side of it, and the line reads as nonsense.
 */
const L = (value: string | number): string => `\u2066${value}\u2069`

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
  onExportBackup: () => Promise<string | null>
  onImportBackup: () => Promise<string | null>
  onNewToken: () => Promise<void>
  onInstall: (tool: 'ytdlp' | 'ytdlp-newest' | 'ffmpeg' | 'whisper') => Promise<void>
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
  onExportBackup,
  onImportBackup,
  onNewToken,
  onInstall
}: Props) {
  const { t, lang } = useI18n()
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
    if (lines.length > 100) { setCapError(t('اكتب 100 حد أقصى على الأكثر.', 'Enter no more than 100 host limits.')); return }
    for (const line of lines) {
      const m = line.trim().match(/^([a-z\d.-]+)\s+(\d+)$/i)
      const cap = m ? Number(m[2]) : 0
      const host = m?.[1].toLowerCase() ?? ''
      if (!m || !host || host.length > 253 || cap < 1 || cap > 1_000_000 || host in hostsKiBps) {
        setCapError(
        t(
          `كل سطر: اسم هوست واحد بالظبط وحدّه، زي ${L('cdn.example.com 512')}. ومفيش هوست متكرر.`,
          'Use one exact hostname and its limit per line, for example cdn.example.com 512. No duplicate hosts.'
        )
      ); return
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
          <h2>{t('الإعدادات', 'Settings')}</h2>
          <button className="icon-btn" onClick={onClose} title={t('اقفل', 'Close')}>
            ✕
          </button>
        </header>

        <div className="dialog-body">
          <div className="section-head">
            <h3>{t('حدود سرعة التنزيل', 'Download speed limits')}</h3>
            <span className="hint">
              {t(
                `لملفات ${L('HTTP/HTTPS')} المباشرة بس. الفيديو اللي بينزل بـ ${L('yt-dlp')} مش بيتحدد.`,
                'Direct HTTP/HTTPS files only. Video downloads through yt-dlp are not capped.'
              )}
            </span>
          </div>
          <label className="field">
            <span className="field-label">{t(`الحد العام بـ ${L('KiB/s')}، و0 معناها بلا حد.`, 'Global cap (KiB/s, 0 is unlimited)')}</span>
            <input type="number" min={0} max={1_000_000} step={1} value={draft.rateLimits?.globalKiBps ?? 0}
              onChange={(event) => setDraft({ ...draft, rateLimits: { globalKiBps: Math.max(0, Math.min(1_000_000, Math.floor(Number(event.target.value) || 0))), hostsKiBps: draft.rateLimits?.hostsKiBps ?? {} } })} />
          </label>
          <label className="field">
            <span className="field-label">
              {t(`حدود الهوستات: اسم الهوست و ${L('KiB/s')}، واحد في كل سطر.`, 'Host caps (hostname and KiB/s, one per line)')}
            </span>
            <textarea className="bulk-links" rows={3} placeholder="cdn.example.com 512" spellCheck={false} value={hostCaps} onChange={(event) => setHostCaps(event.target.value)} />
          </label>
          {capError && <p className="inline-error" role="alert">{capError}</p>}

          <label className="field">
            <span className="field-label">{t('مكان حفظ التنزيلات', 'Save downloads to')}</span>
            <div className="field-row">
              <input value={draft.downloadDir} readOnly />
              <button
                className="ghost"
                onClick={async () => {
                  const folder = await onChooseFolder()
                  setDraft({ ...draft, downloadDir: folder })
                }}
              >
                {t('اختار…', 'Browse…')}
              </button>
            </div>
          </label>

          <label className="field">
            <span className="field-label">
              {t('الاتصالات لكل تنزيل', 'Connections per download')}{' '}
              <span className="hint">
                {t(`${draft.connections} نطاق في نفس الوقت`, `${draft.connections} parallel ranges`)}
              </span>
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
              {t('تنزيلات في نفس الوقت', 'Downloads at the same time')}{' '}
              <span className="hint">{draft.maxConcurrent}</span>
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
              {t('استخدم كوكيز المتصفح ليوتيوب', 'Use browser cookies for YouTube')}{' '}
              <span className="hint">
                {t(
                  'بتساعد لما يوتيوب يطلب تأكيد إنك مش بوت',
                  'helps when YouTube asks you to confirm you are not a bot'
                )}
              </span>
            </span>
            <select
              value={draft.cookiesFromBrowser ?? ''}
              onChange={(event) => setDraft({ ...draft, cookiesFromBrowser: event.target.value || null })}
            >
              <option value="">{t('مقفول', 'Off')}</option>
              <option value="chrome">Chrome</option>
              <option value="edge">Edge</option>
              <option value="firefox">Firefox</option>
              <option value="brave">Brave</option>
              <option value="opera">Opera</option>
            </select>
          </label>

          <div className="tool-card">
            <div>
              <div className="tool-name">{t('التحديثات', 'Updates')}</div>
              <div className="tool-state">{updateLabel(update, t, lang)}</div>
            </div>
            <div className="tool-actions">
              {update?.state === 'ready' ? (
                <button className="primary" onClick={() => void onInstallUpdate()}>
                  {t('اقفل وثبّت', 'Restart and install')}
                </button>
              ) : (
                <button
                  className="ghost"
                  onClick={() => void onCheckUpdate()}
                  disabled={!draft.autoUpdate || update?.state === 'checking'}
                >
                  {update?.state === 'checking' ? t('بيدوّر…', 'Checking…') : t('اتأكد من التحديث', 'Check now')}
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
            <span>{t('يدوّر على تحديثات لوحده', 'Look for updates on its own')}</span>
          </label>

          <label className="switch">
            <input
              type="checkbox"
              checked={draft.playlistArchive}
              onChange={(event) => setDraft({ ...draft, playlistArchive: event.target.checked })}
            />
            <span>{t('قوائم التشغيل تتنزّل كأرشيف واحد', 'Save a whole playlist as one archive')}</span>
          </label>
          <div className="switch-hint">
            {t(
              'مقفول: كل قائمة بتتنزّل في فولدر باسمها والملفات جواه، تفتحها وتتفرج من غير ما تفك حاجة. مفتوح: نفس الملفات بتتلم في ملف zip واحد بنفس الاسم، والفولدر بيتشال بعد ما الأرشيف يتكتب.',
              'Off: a playlist downloads into a folder named after it with the files inside, ready to open and watch. On: the same files are packed into one zip named after the playlist, and the folder is removed once the archive is written.'
            )}
          </div>

          <label className="switch">
            <input
              type="checkbox"
              checked={draft.clipboardWatch}
              onChange={(event) => setDraft({ ...draft, clipboardWatch: event.target.checked })}
            />
            <span>{t('يراقب الحافظة لروابط التنزيل المنسوخة', 'Watch the clipboard for copied download links')}</span>
          </label>
          <div className="switch-hint">
            {t(
              'مقفول في الأصل. بس رابط http أو https بينتهي بنوع ملف نزّل يقدر يجيبه هو اللي بياخده، وبيروح على الطابور على طول. مفيش حاجة تانية في الحافظة بتتقرا ولا بتتحفظ ولا بتتبعت في أي مكان.',
              'Off by default. Only an http or https link that ends in a file type Nazzel can fetch is taken, and it goes straight into the queue. Nothing else on the clipboard is read, kept or sent anywhere.'
            )}
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">yt-dlp</div>
              <div className={`tool-state${tools.ytdlp.unverified ? ' tool-warn' : ''}`}>
                {tools.ytdlp.available
                  ? `${L(tools.ytdlp.version ?? '')} · ${localize(tools.ytdlp.how ?? '', lang)}`
                  : tools.ytdlp.unverified
                    ? t(
                        'مش شغال — النسخة اللي في مجلد الأدوات مش هي اللي اتأكدنا منها. ثبّتها تاني من هنا.',
                        'Not usable — the copy in the tools folder is not the one that was verified. Install it again from here.'
                      )
                    : t(
                        'مش مثبّت — محتاجينه ليوتيوب وباقي مواقع الفيديو',
                        'Not installed — needed for YouTube and other video sites'
                      )}
              </div>
            </div>
            <div className="tool-actions">
              {tools.ytdlp.available && (
                <button
                  className="ghost"
                  onClick={() => onInstall('ytdlp-newest')}
                  disabled={Boolean(installing)}
                  title={t(
                    'بينزّل أحدث إصدار من yt-dlp ويتأكد من البصمة اللي ناشرها. لو فشل، النسخة اللي متثبتة بتفضل زي ما هي.',
                    'Downloads the newest yt-dlp release and checks it against the checksum that release publishes. If it fails, the copy already installed stays as it is.'
                  )}
                >
                  {installing?.tool === 'ytdlp-newest' ? progressLabel(installing) : t('أحدث نسخة', 'Newest')}
                </button>
              )}
              {!tools.ytdlp.available && (
                <button className="ghost" onClick={() => onInstall('ytdlp')} disabled={Boolean(installing)}>
                  {installing?.tool === 'ytdlp' ? progressLabel(installing) : t('ثبّت', 'Install')}
                </button>
              )}
            </div>
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">ffmpeg</div>
              <div className={`tool-state${tools.ffmpeg.unverified ? ' tool-warn' : ''}`}>
                {tools.ffmpeg.available
                  ? t('متاح — محتاجينه لأعلى جودة و MP3', 'Available — needed for 1080p+ and MP3')
                  : tools.ffmpeg.unverified
                    ? t(
                        'مش شغال — النسخة اللي في مجلد الأدوات مش هي اللي اتأكدنا منها. ثبّتها تاني من هنا.',
                        'Not usable — the copy in the tools folder is not the one that was verified. Install it again from here.'
                      )
                    : t(
                        'مش مثبّت — الجودة محدودة ومفيش MP3',
                        'Not installed — video is limited to a single file (usually 720p) and no MP3'
                      )}
              </div>
            </div>
            {!tools.ffmpeg.available && (
              <button className="ghost" onClick={() => onInstall('ffmpeg')} disabled={Boolean(installing)}>
                {installing?.tool === 'ffmpeg' ? progressLabel(installing) : t('ثبّت', 'Install')}
              </button>
            )}
          </div>

          <div className="section-head">
            <h3>{t('التفريغ على الجهاز', 'Local transcription')}</h3>
            <span className="hint">
              {t('نص وملف .srt جنب كل تنزيل يخلص', 'A transcript and an .srt beside every finished download')}
            </span>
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
            {t('فرّغ كل تنزيل يخلص', 'Transcribe every finished download')}
          </label>
          <div className="hint">
            {t(
              `بيشتغل على الجهاز نفسه بـ ${L('whisper.cpp')}. مفيش حاجة بتترفع في أي مكان، وبينزل جنب التنزيل ملف نص وملف ترجمة بامتداد ${L('srt')}.`,
              'Runs on this machine with whisper.cpp. Nothing is uploaded anywhere, and the files land beside the download as name.srt and name.txt.'
            )}
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">{t('الموديل', 'Model')}</div>
              <div className="tool-state">
                {(() => {
                  const note = TRANSCRIBE_MODELS.find((model) => model.id === draft.transcribeModel)?.note
                  return note ? t(note[0], note[1]) : null
                })()}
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
              <div className={`tool-state${tools.whisper.unverified ? ' tool-warn' : ''}`}>
                {tools.whisper.available
                  ? t(`مثبّت · موديل ${L(tools.whisper.model ?? '')}`, `Installed · ${tools.whisper.model} model`)
                  : tools.whisper.unverified
                    ? t(
                        'مش شغال — النسخة اللي على الجهاز مش هي اللي اتأكدنا منها. ثبّتها تاني من هنا.',
                        'Not usable — the build on this machine is not the one that was verified. Install it again from here.'
                      )
                    : t('مش مثبّت — محتاجينه لأي تفريغ', 'Not installed — needed for any transcript')}
              </div>
            </div>
            <button className="ghost" onClick={() => onInstall('whisper')} disabled={Boolean(installing)}>
              {installing?.tool === 'whisper'
                ? progressLabel(installing)
                : tools.whisper.available
                  ? t('حدّث', 'Update')
                  : t('ثبّت', 'Install')}
            </button>
          </div>

          <div className="section-head">
            <h3>{t('إضافة المتصفح', 'Browser extension')}</h3>
            <span className="hint">
              {t('ابعت الصفحة اللي إنت عليها على الطابور على طول', 'Send the page you are on straight to the queue')}
            </span>
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">{t('الاتصال', 'Connection')}</div>
              <div className="tool-state">
                {bridge.running
                  ? t(
                      `بيسمع على ${L(`127.0.0.1:${bridge.port}`)} — الجهاز ده بس`,
                      `Listening on 127.0.0.1:${bridge.port} — this computer only`
                    )
                  : bridge.error
                    ? t(`واقف: ${L(bridge.error)}`, `Stopped: ${bridge.error}`)
                    : t('مقفول — الإضافة مش هتقدر تضيف تنزيلات', 'Off — the extension cannot add downloads')}
              </div>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={draft.bridgeEnabled}
                onChange={(event) => setDraft({ ...draft, bridgeEnabled: event.target.checked })}
              />
              <span>{t('اسمح', 'Allow')}</span>
            </label>
          </div>

          <label className="field">
            <span className="field-label">
              {t('البورت', 'Port')}{' '}
              <span className="hint">
                {t('لازم يطابق إعدادات الإضافة', "must match the extension's settings")}
              </span>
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
              {t('التوكن', 'Token')}{' '}
              <span className="hint">
                {t('الإضافة لازم تبعته مع كل طلب', 'the extension must send this with every request')}
              </span>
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
                {copied ? t('اتنسخ', 'Copied') : t('انسخ', 'Copy')}
              </button>
            </div>
          </label>

          <div className="tool-card">
            <div>
              <div className="tool-name">{t('مجلد الإضافة', 'Extension folder')}</div>
              <div className="tool-state">
                {extension?.exists
                  ? t(
                      `${L(extension.files)} ملف، متثبّتة مع البرنامج`,
                      `${extension.files} files, installed with the app`
                    )
                  : (extension?.error ?? t('مش موجود في النسخة دي', 'Not available in this build'))}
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
                {copiedPath ? t('اتنسخ', 'Copied') : t('انسخ المسار', 'Copy path')}
              </button>
            </div>
          </div>

          <div className="install-steps">
            <span className="hint">
              {t(
                `1. افتح صفحة الإضافات وشغّل ${L('Developer mode')}. 2. اختار ${L('Load unpacked')} والزق المسار اللي فوق.`,
                '1. Open the extensions page and turn on Developer mode. 2. Load unpacked, and paste the path above.'
              )}
            </span>
            <div className="step-actions">
              <button
                className="ghost"
                onClick={async () => {
                  const result = await onOpenExtensions('edge')
                  setOpenNote(
                    result.asked
                      ? t(
                          `طلبنا من ويندوز يفتح ${L(result.url)}. لو مفيش حاجة فتحت، اكتبه في شريط العنوان.`,
                          `Asked Windows to open ${result.url}. If nothing opened, type it in the address bar.`
                        )
                      : t(
                          `مقدرناش نفتح ${L(result.url)}: ${L(result.error ?? 'خطأ مش معروف')}. اكتبه في شريط العنوان.`,
                          `Could not open ${result.url}: ${result.error ?? 'unknown error'}. Type it in the address bar.`
                        )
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
                      ? t(
                          `طلبنا من ويندوز يفتح ${result.url}. لو مفيش حاجة فتحت، اكتبه في شريط العنوان.`,
                          `Asked Windows to open ${result.url}. If nothing opened, type it in the address bar.`
                        )
                      : t(
                          `مقدرناش نفتح ${result.url}: ${result.error ?? 'خطأ مش معروف'}. اكتبه في شريط العنوان.`,
                          `Could not open ${result.url}: ${result.error ?? 'unknown error'}. Type it in the address bar.`
                        )
                  )
                }}
              >
                Chrome
              </button>
              <button className="ghost" onClick={() => void onNewToken()}>
                {t('توكن جديد', 'New token')}
              </button>
            </div>
          </div>

          <div className="section-head">
            <h3>{t('نسخة احتياطية', 'Backup and restore')}</h3>
            <span className="hint">
              {t('الإعدادات وقائمة التحميل في ملف واحد', 'The settings and the queue in one file')}
            </span>
          </div>

          <div className="tool-card">
            <div>
              <div className="tool-name">{t('احفظ أو ارجّع', 'Save or restore')}</div>
              <div className="tool-state">
                {t(
                  'الملف فيه الإعدادات والقائمة. الملفات نفسها مش جواه. الاستيراد بيضيف الناقص وبيسيب اللي موجود.',
                  'The file holds the settings and the queue, not the downloads themselves. Importing adds what is missing and leaves what is already here.'
                )}
              </div>
            </div>
            <div className="field-row">
              <button
                className="ghost"
                onClick={async () => setOpenNote(await onExportBackup())}
              >
                {t('احفظ نسخة', 'Save a backup')}
              </button>
              <button
                className="ghost"
                onClick={async () => setOpenNote(await onImportBackup())}
              >
                {t('ارجّع من نسخة', 'Restore a backup')}
              </button>
            </div>
          </div>

          {openNote && <div className="hint open-note">{openNote}</div>}

        </div>

        <footer className="dialog-foot">
          <button className="ghost" onClick={onClose}>
            {t('إلغاء', 'Cancel')}
          </button>
          <button className="primary" onClick={save} disabled={saving}>
            {saving ? t('بيتحفظ…', 'Saving…') : t('حفظ', 'Save')}
          </button>
        </footer>
      </div>
    </div>
  )
}

function updateLabel(update: UpdateStatus | null, t: (ar: string, en: string) => string, lang: 'ar' | 'en'): string {
  if (!update) return t('لسه ما اتأكدش', 'Not checked yet')
  switch (update.state) {
    case 'disabled':
      return t('مقفول — مش هيدوّر على نسخة جديدة', 'Off — it will not look for a new version')
    case 'idle':
      return t(
        `إنت على ${L(update.currentVersion)}. بيدوّر لوحده كل كام ساعة.`,
        `You are on ${update.currentVersion}. It checks on its own every few hours.`
      )
    case 'checking':
      return t('بيدوّر على نسخة جديدة…', 'Looking for a new version…')
    case 'up-to-date':
      return t(`إنت على أحدث نسخة (${L(update.currentVersion)}).`, `You are up to date (${update.currentVersion}).`)
    case 'available':
      return t(`لقينا نسخة ${L(update.version ?? '')} — بننزّلها…`, `Version ${update.version} found — downloading…`)
    case 'downloading':
      return t(`بننزّل ${L(`${update.percent ?? 0}%`)}`, `Downloading ${update.percent ?? 0}%`)
    case 'ready':
      return t(
        `نسخة ${L(update.version ?? '')} اتنزّلت وجاهزة. مش هيقفل البرنامج طول ما فيه تنزيل شغال.`,
        `Version ${update.version} is downloaded and ready. It will not restart while a download is running.`
      )
    case 'error':
      // Engine messages carry both languages; the window picks its half.
      return update.error
        ? localize(update.error, lang)
        : t('حصل خطأ أثناء البحث عن تحديث', 'Something went wrong while checking')
    default:
      return ''
  }
}

function progressLabel(installing: { received: number; total: number | null }): string {
  if (!installing.total) return bytes(installing.received)
  return `${Math.round((installing.received / installing.total) * 100)}%`
}
