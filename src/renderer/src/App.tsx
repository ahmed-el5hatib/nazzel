import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { arForLog } from '../../shared/i18n-error'
import type { AppState, BridgeStatus, ExtensionInfo, Job, Settings, ToolState, UpdateStatus, VideoInfo } from './lib/app-types'
import { shouldShowBanner } from '../../shared/update-rules'
import type { PlaylistSummary } from '../../shared/video-plan'
import type { AddPayload } from './components/AddBar'
import AddBar from './components/AddBar'
import BulkDialog from './components/BulkDialog'
import SnifferDialog from './components/SnifferDialog'
import { matchesHistory } from '../../shared/bulk-links'
import JobRow from './components/JobRow'
import SettingsDialog from './components/SettingsDialog'
import AboutDialog from './components/AboutDialog'
import { GearIcon, MoonIcon, SunIcon } from './components/Icons'
import { localize, useI18n } from './lib/i18n'
import { bytes, speed } from './lib/format'

type Filter = 'all' | 'active' | 'done'

const EMPTY_TOOLS: ToolState = {
  ytdlp: { available: false, path: null, version: null, how: null },
  ffmpeg: { available: false, path: null },
  whisper: { available: false, path: null, model: null }
}

export default function App() {
  const { lang, setLang, t } = useI18n()
  const [jobs, setJobs] = useState<Job[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [tools, setTools] = useState<ToolState>(EMPTY_TOOLS)
  const [bridge, setBridge] = useState<BridgeStatus>({ running: false, port: 47821, error: null })
  const [extension, setExtension] = useState<ExtensionInfo | null>(null)
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [bannerDismissed, setBannerDismissed] = useState(false)
  // The launch popup: shown once per run, the first time a newer version is
  // known, so an update is visible the moment the app opens rather than only in
  // Settings. After it is dismissed the strip at the top keeps the state.
  const [updatePopup, setUpdatePopup] = useState<{ version: string; state: string; percent: number | null } | null>(null)
  const updatePrompted = useRef(false)
  const [version, setVersion] = useState('0.1.0')
  const [portable, setPortable] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [showBulk, setShowBulk] = useState(false)
  const [sniffUrl, setSniffUrl] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showAbout, setShowAbout] = useState(false)
  const [installing, setInstalling] = useState<{ tool: string; received: number; total: number | null } | null>(null)
  const [logs, setLogs] = useState<Array<{ id: string; line: string; at: number }>>([])
  const [showLogs, setShowLogs] = useState(false)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const stored = window.localStorage.getItem('nazzel-theme')
    if (stored === 'light' || stored === 'dark') return stored
    if (window.nazzel.initialTheme === 'dark') return 'dark'
    return 'light'
  })
  const [notice, setNotice] = useState<string | null>(null)
  const [freeSpace, setFreeSpace] = useState<number | null>(null)
  const noticeTimer = useRef<number | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('nazzel-theme', theme)
  }, [theme])

  useEffect(() => {
    window.nazzel.state().then((state: AppState) => {
      setJobs(state.jobs)
      setSettings(state.settings)
      setTools(state.tools)
      setBridge(state.bridge)
      setUpdate(state.update)
      setVersion(state.version)
      setPortable(state.portableDataDir ?? null)
      void window.nazzel.extensionFolder().then(setExtension)
    })
    const offJobs = window.nazzel.onJobs(setJobs)
    const offTools = window.nazzel.onTools(setTools)
    const offBridge = window.nazzel.onBridge(setBridge)
    const offUpdate = window.nazzel.onUpdate((status) => setUpdate(status as UpdateStatus))
    const offSettings = window.nazzel.onSettings(setSettings)
    const offProgress = window.nazzel.onToolProgress((progress) => setInstalling(progress))
    const offLog = window.nazzel.onLog((entry) =>
      setLogs((previous) => [...previous.slice(-120), { ...entry, at: Date.now() }])
    )
    return () => {
      offJobs()
      offTools()
      offBridge()
      offUpdate()
      offSettings()
      offProgress()
      offLog()
    }
  }, [])

  useEffect(() => {
    if (!update || updatePrompted.current) return
    if (update.state !== 'available' && update.state !== 'downloading' && update.state !== 'ready') return
    updatePrompted.current = true
    setUpdatePopup({ version: update.version ?? '', state: update.state, percent: update.percent })
  }, [update])

  useEffect(() => {
    if (!updatePopup || !update) return
    setUpdatePopup({ version: update.version ?? updatePopup.version, state: update.state, percent: update.percent })
  }, [update])

  const busyJobs = useMemo(
    () => jobs.filter((job) => ['queued', 'probing', 'downloading', 'processing'].includes(job.status)).length,
    [jobs]
  )

  const flash = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000)
  }, [])

  const add = useCallback(
    async (input: AddPayload) => {
      // The error is shown where the link was typed, by the Add bar itself, in the
      // half of the message this window speaks. Flashing it here as well put the
      // same sentence on screen twice, and in a bulk paste it flashed once per
      // failed link.
      await window.nazzel.add(input)
    },
    []
  )

  const fetchFormats = useCallback(async (url: string): Promise<VideoInfo> => window.nazzel.listFormats(url), [])
  const fetchPlaylist = useCallback(
    async (url: string): Promise<PlaylistSummary> => window.nazzel.listPlaylist(url),
    []
  )

  const counts = useMemo(() => {
    const active = jobs.filter((job) => ['downloading', 'probing', 'processing', 'queued'].includes(job.status)).length
    const done = jobs.filter((job) => job.status === 'completed').length
    return { all: jobs.length, active, done }
  }, [jobs])

  // One handler per action, made once, so a row that did not change keeps the
  // same props and does not have to be drawn again on every progress push.
  const onPauseJob = useCallback((id: string) => { void window.nazzel.pause(id) }, [])
  const onResumeJob = useCallback((id: string) => { void window.nazzel.resume(id) }, [])
  const onCancelJob = useCallback((id: string) => { void window.nazzel.cancel(id) }, [])
  const onRemoveJob = useCallback((id: string) => { void window.nazzel.remove(id) }, [])
  const onRevealJob = useCallback(
    async (id: string) => {
      const result = await window.nazzel.reveal(id)
      if (!result.ok) flash(result.reason ?? t('مش قادر يفتح مكان الملف', 'The file location could not be opened'))
    },
    [flash, t]
  )
  const onTranscribeJob = useCallback(
    (id: string) => {
      void window.nazzel.transcribeAgain(id)
      flash(t('بنعيد التفريغ من الأول…', 'Running the transcript again…'))
    },
    [flash, t]
  )
  const onRedownloadJob = useCallback(
    async (id: string) => {
      const job = await window.nazzel.redownload(id)
      if (!job) flash(t('مش قادر ينزّل السطر ده تاني دلوقتي', 'That row cannot be downloaded again right now'))
      else flash(t('رجّعناه للطابور — هينزل تاني بنفس الإعدادات', 'Back in the queue — it downloads again with the same settings'))
    },
    [flash, t]
  )

  // How much room the download folder's device has. Asked again whenever the
  // folder changes and whenever the queue starts or stops moving, so the number
  // is not a reading from the start of the session.
  useEffect(() => {
    void window.nazzel.diskSpace().then(setFreeSpace)
  }, [settings?.downloadDir, counts.done, anyActive])

  const visible = useMemo(() => {
    const matched = jobs.filter((job) => matchesHistory(job, search))
    if (filter === 'active') {
      return matched.filter((job) => ['downloading', 'probing', 'processing', 'queued', 'paused'].includes(job.status))
    }
    if (filter === 'done') return matched.filter((job) => ['completed', 'canceled'].includes(job.status))
    return matched
  }, [jobs, filter, search])

  // A long history used to be drawn in one go, and the window stayed blank until
  // every row existed. The first screenful is drawn at once and the rest follow
  // in small chunks, so the list appears immediately and fills down the page.
  const [drawnRows, setDrawnRows] = useState(60)
  useEffect(() => {
    setDrawnRows(60)
  }, [filter, search])
  useEffect(() => {
    if (drawnRows >= visible.length) return
    const timer = window.setTimeout(() => {
      setDrawnRows((current) => Math.min(visible.length, current + 120))
    }, 16)
    return () => window.clearTimeout(timer)
  }, [drawnRows, visible.length])
  const drawn = drawnRows >= visible.length ? visible : visible.slice(0, drawnRows)

  const totalSpeed = jobs.reduce((sum, job) => sum + (job.speed || 0), 0)
  const anyActive = jobs.some((job) => ['downloading', 'probing', 'processing', 'queued'].includes(job.status))
  const failedCount = jobs.filter((job) => job.status === 'error' || job.status === 'canceled').length
  const pausedCount = jobs.filter((job) => job.status === 'paused').length

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src="./assets/nazzel-icon-128.png" alt="Nazzel" width={30} height={30} />
          <div className="brand-text">
            <span className="brand-name">Nazzel</span>
            <span className="brand-sub">
              <span className="arabic">نزّل</span>
              <span>{t('· مدير تحميلات', '· download manager')}</span>
            </span>
          </div>
        </div>

        <div className="topbar-right">
          <div className="tool-chips">
            <span className={`chip ${tools.ytdlp.available ? 'ok' : 'off'}`} title={tools.ytdlp.how ?? 'yt-dlp not found'}>
              yt-dlp {tools.ytdlp.available ? t('جاهز', 'ready') : t('ناقص', 'missing')}
            </span>
            <span className={`chip ${tools.ffmpeg.available ? 'ok' : 'off'}`}>
              ffmpeg {tools.ffmpeg.available ? t('جاهز', 'ready') : t('ناقص', 'missing')}
            </span>
          </div>
          <button
            className="icon-btn"
            title={theme === 'light' ? t('حوّل للغامق', 'Switch to dark') : t('حوّل للفاتح', 'Switch to light')}
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          >
            {theme === 'light' ? <MoonIcon /> : <SunIcon />}
          </button>
          <button
            className="icon-btn lang-btn"
            title={t('English', 'العربية')}
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          >
            {lang === 'ar' ? 'EN' : 'ع'}
          </button>
          <button className="icon-btn" title={t('الإعدادات', 'Settings')} onClick={() => setShowSettings(true)}>
            <GearIcon />
          </button>
          <button className="ghost small" onClick={() => setShowAbout(true)}>
            {t('حول', 'About')}
          </button>
        </div>
      </header>

      {update &&
        shouldShowBanner({
          enabled: update.enabled,
          state: update.state,
          dismissed: bannerDismissed,
          version: update.version
        }) && (
          <div className="update-banner" role="status">
            <div className="update-banner-text">
              <strong>{t(`فيه نسخة جديدة ${update.version}`, `Version ${update.version} is available`)}</strong>
              <span>
                {update.state === 'ready'
                  ? busyJobs > 0
                    ? t(
                        'التحديث جاهز، وهيتثبّت أول ما التحميل الحالي يخلص.',
                        'The update is ready and will install as soon as the current download finishes.'
                      )
                    : t(
                        'التحديث جاهز — اضغط تحديث والبرنامج هيفتح تاني على النسخة الجديدة.',
                        'The update is ready — press Update and the app reopens on the new version.'
                      )
                  : t(
                      `بيتنزّل في الخلفية… ${update.percent ?? 0}%`,
                      `Downloading in the background… ${update.percent ?? 0}%`
                    )}
              </span>
            </div>
            <div className="update-banner-actions">
              {update.state === 'ready' && (
                <button
                  className="primary small"
                  onClick={async () => {
                    const result = await window.nazzel.updateInstall()
                    if (!result.ok) flash(result.reason ?? t('مش قادر يثبّت التحديث دلوقتي', 'The update cannot be installed right now'))
                  }}
                >
                  {t('تحديث', 'Update')}
                </button>
              )}
              <button className="ghost small" onClick={() => setBannerDismissed(true)}>
                {t('لاحقًا', 'Later')}
              </button>
            </div>
          </div>
        )}

      <section className="hero">
        <AddBar
          onAdd={add}
          onFetchFormats={fetchFormats}
          onFetchPlaylist={fetchPlaylist}
          onSniff={(url) => setSniffUrl(url)}
          ytDlpReady={tools.ytdlp.available}
          ffmpegReady={tools.ffmpeg.available}
        />
        <button className="ghost small bulk-button" onClick={() => setShowBulk(true)}>{t('كذا لينك مع بعض', 'Add multiple links')}</button>
        {showBulk && <BulkDialog onAdd={add} onClose={() => setShowBulk(false)} />}
        {sniffUrl !== null && (
          <SnifferDialog
            initialUrl={sniffUrl}
            onQueue={async (items, pageUrl) => {
              // The page goes along as the Referer: a host that served the link
              // on its own page often refuses the file without it.
              for (const item of items) await add({ url: item.url, kind: 'file', referer: pageUrl })
            }}
            onClose={() => setSniffUrl(null)}
          />
        )}
        {!tools.ytdlp.available && (
          <div className="banner">
            yt-dlp is not installed yet, so YouTube links will download as ordinary files. Open{' '}
            <button className="link" onClick={() => setShowSettings(true)}>
              Settings
            </button>{' '}
            to install it in one click.
          </div>
        )}
        {notice && <div className="banner error">{notice}</div>}
      </section>

      <section className="toolbar">
        <div className="tabs">
          {(['all', 'active', 'done'] as Filter[]).map((key) => (
            <button key={key} className={`tab ${filter === key ? 'on' : ''}`} onClick={() => setFilter(key)}>
              {key === 'all' ? t('الكل', 'All') : key === 'active' ? t('بينزل', 'In progress') : t('خلص', 'Finished')}
              <span className="count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <input type="search" className="history-search" aria-label={t('دوّر في التحميلات', 'Search download history')}
            placeholder={t('دوّر في اللي نزّلته', 'Search downloads')} value={search} onChange={(event) => setSearch(event.target.value)} />
          {totalSpeed > 0 && <span className="total-speed">{speed(totalSpeed)}</span>}
          <button className="ghost small" onClick={() => setShowLogs((value) => !value)}>
            {showLogs ? t('اقفل السجل', 'Hide log') : t('السجل', 'Log')}
          </button>
          {failedCount > 0 && (
            <button
              className="ghost small"
              title={t('كل سطر فشل أو اتوقف يرجع الطابور', 'Every failed or stopped row goes back in the queue')}
              onClick={async () => {
                const count = await window.nazzel.retryFailed()
                if (count > 0) flash(t(`رجّعنا ${count} سطر للطابور`, `${count} rows are back in the queue`))
              }}
            >
              {t(`جرّب الفاشل (${failedCount})`, `Retry failed (${failedCount})`)}
            </button>
          )}
          {anyActive && (
            <button
              className="ghost small"
              title={t('يوقف كل اللي بينزل ويسيب الملفات الناقصة زي ما هي', 'Stops everything that is moving and keeps every partial file')}
              onClick={() => void window.nazzel.pauseAll()}
            >
              {t('وقّف الكل', 'Pause all')}
            </button>
          )}
          {!anyActive && pausedCount > 0 && (
            <button className="ghost small" onClick={() => void window.nazzel.resumeAll()}>
              {t(`كمّل الكل (${pausedCount})`, `Resume all (${pausedCount})`)}
            </button>
          )}
          <button className="ghost small" onClick={() => window.nazzel.clearFinished()}>
            {t('نظّف اللي خلص', 'Clear finished')}
          </button>
          <button
            className="ghost small"
            onClick={async () => {
              const result = await window.nazzel.openFolder()
              if (!result.ok) flash(result.reason ?? t('مش قادر يفتح الفولدر', 'The folder could not be opened'))
            }}
          >
            {t('افتح الفولدر', 'Open folder')}
          </button>
        </div>
      </section>

      <main className="list">
        {visible.length === 0 ? (
          <div className="empty">
            <img className="mascot" src="./assets/mascot-sprint.webp" alt="" width={180} height={180} />
            <div className="empty-text">
              <h3>
                {search.trim()
                  ? t('مفيش نتايج بالاسم ده', 'No matching downloads')
                  : filter === 'all'
                    ? t('لسه مفيش حاجة بتنزل', 'Nothing downloading yet')
                    : t('مفيش حاجة هنا', 'Nothing here')}
              </h3>
              <p>
                {search.trim()
                  ? t('جرّب اسم ملف تاني، أو هوست تاني، أو لينك تاني.', 'Try a different file name, host, or link.')
                  : t(
                      'حط لينك فوق. الملفات بتتقسم على كذا اتصال، ولينكات الفيديو بتوريك الجودات الأول. ولو معاك صفحة فيها كذا ملف، افتح «صيّاد الميديا».',
                      'Paste a link above. Files are split across several connections, and video links show their formats first. If you have a page with several files on it, open the media sniffer.'
                    )}
              </p>
            </div>
          </div>
        ) : (
          drawn.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              onPause={onPauseJob}
              onResume={onResumeJob}
              onCancel={onCancelJob}
              onRemove={onRemoveJob}
              onReveal={onRevealJob}
              onTranscribe={onTranscribeJob}
              onRedownload={onRedownloadJob}
            />
          ))
        )}
        {visible.length > 0 && !search.trim() && !anyActive && counts.done > 0 && (
          <div className="done-strip">
            <img className="mascot" src="./assets/mascot-dive.webp" alt="" width={168} height={168} />
            <div className="done-text">
              <strong>{t('خلصت كلها.', 'All caught up.')}</strong>
              <span>
                {counts.done === 1
                  ? t('ملف واحد خلص واتحفظ.', '1 file finished and saved.')
                  : t(`${counts.done} ملفات خلصوا واتحفظوا.`, `${counts.done} files finished and saved.`)}
              </span>
            </div>
          </div>
        )}
      </main>

      {showLogs && (
        <section className="logpanel">
          {logs.length === 0 ? (
            <div className="logline muted">{t('لسه مفيش نشاط.', 'No activity yet.')}</div>
          ) : (
            logs.slice(-40).map((entry, index) => (
              <div className="logline" key={`${entry.at}-${index}`}>
                <span className="logtime">
                  {new Date(entry.at).toLocaleTimeString(lang === 'ar' ? 'ar-EG-u-nu-latn' : undefined)}
                </span>
                {lang === 'ar' ? (arForLog(entry.line) ?? entry.line) : entry.line}
              </div>
            ))
          )}
        </section>
      )}

      <footer className="statusbar">
        <span>
          {settings ? (
            <>
              {t('بيتحفظ في', 'Saving to')} <bdi dir="ltr">{settings.downloadDir}</bdi>
            </>
          ) : (
            t('بيحمّل…', 'Loading…')
          )}
          {portable ? ` · ${t('نسخة محمولة، بياناتها في', 'portable, data in')} ${portable}` : ''}
          {freeSpace !== null ? ` · ${t(`${bytes(freeSpace)} فاضية`, `${bytes(freeSpace)} free`)}` : ''}
        </span>
        <span className="statusbar-right">
          {settings
            ? t(
                `${settings.connections} اتصال · ${settings.maxConcurrent} في نفس الوقت`,
                `${settings.connections} connections · ${settings.maxConcurrent} at a time`
              )
            : ''}
        </span>
      </footer>

      {updatePopup && (
        <div className="overlay" onClick={() => setUpdatePopup(null)}>
          <div className="dialog narrow" onClick={(event) => event.stopPropagation()}>
            <header className="dialog-head">
              <h2>{t(`فيه نسخة جديدة ${updatePopup.version}`, `Version ${updatePopup.version} is available`)}</h2>
              <button className="icon-btn" onClick={() => setUpdatePopup(null)} title={t('اقفل', 'Close')}>
                X
              </button>
            </header>
            <div className="dialog-body">
              <p>
                {updatePopup.state === 'ready'
                  ? busyJobs > 0
                    ? t(
                        'التحديث اتحمّل وجاهز، وهيتثبّت أول ما التحميل الحالي يخلص.',
                        'The update is downloaded and ready, and installs as soon as the current download finishes.'
                      )
                    : t(
                        'التحديث اتحمّل وجاهز — اضغط تحديث والبرنامج هيفتح تاني على النسخة الجديدة.',
                        'The update is downloaded and ready — press Update and the app reopens on the new version.'
                      )
                  : updatePopup.state === 'available'
                    ? t('بينزّل في الخلفية دلوقتي، من غير ما تعمل حاجة.', 'Downloading in the background now. Nothing for you to do.')
                    : t(`بينزّل في الخلفية… ${updatePopup.percent ?? 0}%`, `Downloading in the background… ${updatePopup.percent ?? 0}%`)}
              </p>
              <div className="dialog-actions">
                {updatePopup.state === 'ready' && (
                  <button
                    className="primary"
                    onClick={async () => {
                      const result = await window.nazzel.updateInstall()
                      if (!result.ok) flash(result.reason ?? t('مش قادر يثبّت التحديث دلوقتي', 'The update cannot be installed right now'))
                    }}
                  >
                    {t('تحديث', 'Update')}
                  </button>
                )}
                <button className="ghost" onClick={() => setUpdatePopup(null)}>
                  {t('لاحقًا', 'Later')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showSettings && settings && (
        <SettingsDialog
          settings={settings}
          tools={tools}
          bridge={bridge}
          extension={extension}
          update={update}
          onCheckUpdate={async () => {
            const status = await window.nazzel.updateCheck()
            setUpdate(status as UpdateStatus)
            if (status.state === 'up-to-date') flash(t('إنت على أحدث نسخة', 'You are on the newest version'))
            else if (status.state === 'error')
              flash(status.error ? localize(status.error, lang) : t('مش قادر أتأكد من التحديث', 'Could not check for updates'))
          }}
          onInstallUpdate={async () => {
            const result = await window.nazzel.updateInstall()
            if (!result.ok) flash(result.reason ?? t('مش قادر يثبّت التحديث دلوقتي', 'The update cannot be installed right now'))
          }}
          onOpenExtensions={(browser) => window.nazzel.openExtensionsPage(browser)}
          installing={installing}
          onClose={() => {
            setShowSettings(false)
            setInstalling(null)
          }}
          onSave={async (patch) => {
            const next = await window.nazzel.updateSettings(patch)
            setSettings(next)
          }}
          onChooseFolder={() => window.nazzel.chooseFolder()}
          onExportBackup={async () => {
            const result = await window.nazzel.exportBackup()
            if (result.canceled) return null
            if (!result.ok) return result.reason ?? t('مش قادر يحفظ النسخة', 'The backup could not be saved')
            return t(
              `اتحفظت نسخة فيها ${result.jobs ?? 0} سطر في ${result.path ?? ''}`,
              `Saved a backup of ${result.jobs ?? 0} rows to ${result.path ?? ''}`
            )
          }}
          onImportBackup={async () => {
            const result = await window.nazzel.importBackup()
            if (result.canceled) return null
            if (!result.ok) return result.reason ?? t('مش قادر يقرا النسخة', 'The backup could not be read')
            return t(
              `اتضاف ${result.added ?? 0} سطر، و${result.skipped ?? 0} كانوا موجودين بالفعل`,
              `Added ${result.added ?? 0} rows and skipped ${result.skipped ?? 0} that were already queued`
            )
          }}
          onNewToken={async () => {
            const next = await window.nazzel.newBridgeToken()
            setSettings(next)
            flash(t('توكن جديد — الزقه في الإضافة تاني', 'New token — paste it into the extension again'))
          }}
          onInstall={async (tool) => {
            setInstalling({ tool, received: 0, total: null })
            const result = await window.nazzel.installTool(tool)
            setInstalling(null)
            if (!result.ok) flash(result.error ?? t('التثبيت فشل', 'Install failed'))
            else setTools(result.tools)
          }}
        />
      )}

      {showAbout && <AboutDialog version={version} tools={tools} onClose={() => setShowAbout(false)} />}
    </div>
  )
}
