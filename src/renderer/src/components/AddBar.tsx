import { useEffect, useMemo, useRef, useState } from 'react'
import type { VideoInfo } from '../../../main/engine/types'
import { duration } from '../lib/format'
import { isVideoUrl } from '../../../shared/video-hosts'
import {
  AUDIO_BITRATES,
  DEFAULT_AUDIO,
  audioFormatsFor,
  PLAYLIST_QUALITIES,
  qualityLabel,
  qualitySelector,
  type PlaylistQuality,
  classifyUrl,
  type AudioFormat,
  type PlaylistSummary
} from '../../../shared/video-plan'
import { CaptionsIcon, ClockIcon, FolderIcon, ListIcon, MusicIcon, SniffIcon, VideoIcon } from './Icons'
import { lecturePreset } from '../../../shared/lecture'
import { localize, useI18n } from '../lib/i18n'

export const VIDEO_URL = { test: (value: string) => isVideoUrl(value) }

export interface AddPayload {
  url: string
  kind: 'file' | 'video'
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
  /** Epoch ms; the queue holds the job until then. Absent means start now. */
  startAt?: number | null
  /** Ask for a local .srt and text transcript after the download. */
  transcribe?: boolean
  /** Save into this folder under the download directory. */
  folder?: string | null
  /** The page a sniffed link came from, sent as Referer. */
  referer?: string | null
}

interface Props {
  onAdd: (input: AddPayload) => Promise<void>
  onFetchFormats: (url: string) => Promise<VideoInfo>
  onFetchPlaylist: (url: string) => Promise<PlaylistSummary>
  /** Opens the sniffer for whatever is in the box; a page, not a single file. */
  onSniff: (url: string) => void
  ytDlpReady: boolean
  ffmpegReady: boolean
}

const AUDIO_LABEL: Record<AudioFormat, string> = {
  mp3: 'MP3',
  m4a: 'M4A',
  native: 'الأصلي'
}

export default function AddBar({ onAdd, onFetchFormats, onFetchPlaylist, onSniff, ytDlpReady, ffmpegReady }: Props) {
  const { lang, t } = useI18n()
  // Empty means start now, which is what almost every download wants.
  const [startAt, setStartAt] = useState('')
  function startAtMs(): number | null {
    if (!startAt) return null
    const when = new Date(startAt).getTime()
    if (!Number.isFinite(when) || when <= Date.now()) {
      throw new Error('Choose a future start time, or clear it to start without a schedule.')
    }
    return when
  }
  function submitAdd(payload: AddPayload): Promise<void> {
    return onAdd({ ...payload, startAt: startAtMs() })
  }
  const [url, setUrl] = useState(() => window.nazzel.initialUrl ?? '')
  const [video, setVideo] = useState<VideoInfo | null>(null)
  const [selected, setSelected] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'video' | 'audio'>('video')
  const [audioFormat, setAudioFormat] = useState<AudioFormat>(DEFAULT_AUDIO.format)
  const [audioBitrate, setAudioBitrate] = useState(DEFAULT_AUDIO.bitrateKbps)
  const [subtitleKey, setSubtitleKey] = useState('')
  const [playlist, setPlaylist] = useState<PlaylistSummary | null>(null)
  const [playlistOpen, setPlaylistOpen] = useState(false)
  const [chosen, setChosen] = useState<number[]>([])
  const [playlistQuality, setPlaylistQuality] = useState<PlaylistQuality>('best')
  const [transcribe, setTranscribe] = useState(false)
  const [lecture, setLecture] = useState(false)
  const [course, setCourse] = useState('')
  const requestId = useRef(0)

  const shape = useMemo(() => classifyUrl(url), [url])
  const isVideoPage = shape.isVideoPage && isVideoUrl(url.trim())
  const listShape = shape.container === 'playlist' || shape.container === 'channel'
  const playlistMode = listShape || playlistOpen
  const audioFormats = audioFormatsFor(ffmpegReady)
  const tracks = video?.subtitles ?? []
  const lecturePlan = useMemo(
    () => lecturePreset({ course, subtitleCodes: tracks.map((track) => (track.auto ? `${track.code}-auto` : track.code)) }),
    [course, tracks]
  )
  const manualTracks = tracks.filter((track) => !track.auto)
  const autoTracks = tracks.filter((track) => track.auto)

  useEffect(() => {
    setVideo(null)
    setPlaylist(null)
    setPlaylistOpen(false)
    setChosen([])
    setSelected(0)
    setSubtitleKey('')
    setError(null)
    if (!isVideoPage || !ytDlpReady) return
    const id = ++requestId.current
    const timer = setTimeout(async () => {
      try {
        setBusy(true)
        if (listShape) {
          const summary = await onFetchPlaylist(url.trim())
          if (requestId.current !== id) return
          setPlaylist(summary)
          // Everything is offered as the starting point; narrowing it is one click.
          setChosen(summary.entries.map((entry) => entry.index))
        } else {
          const info = await onFetchFormats(url.trim())
          if (requestId.current === id) setVideo(info)
        }
      } catch (err) {
        if (requestId.current === id) setError(localize(err instanceof Error ? err.message : String(err), lang))
      } finally {
        if (requestId.current === id) setBusy(false)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [url, isVideoPage, listShape, ytDlpReady, onFetchFormats, onFetchPlaylist])

  function toggleItem(index: number) {
    setChosen((current) =>
      current.includes(index) ? current.filter((value) => value !== index) : [...current, index].sort((a, b) => a - b)
    )
  }

  function subtitleChoice(): { langs: string[] | null; includeAuto: boolean } {
    if (!subtitleKey) return { langs: null, includeAuto: false }
    if (subtitleKey.startsWith('auto:')) return { langs: [subtitleKey.slice(5)], includeAuto: true }
    return { langs: [subtitleKey], includeAuto: false }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const target = url.trim()
    if (!target) return
    setError(null)

    if (isVideoPage && !ytDlpReady) {
      setError(
        t(
          'الرابط ده فيديو، ومحتاج yt-dlp عشان ينزل. ثبّته من Settings الأول — التحميل العادي هينزّل صفحة HTML.',
          'This link is a video page and needs yt-dlp. Install it in Settings first — the plain downloader would save an HTML page.'
        )
      )
      return
    }
    if (playlistMode && !playlist) {
      setError(t('استنى لحد ما محتوى القائمة يظهر، أو اضغط Add تاني بعد لحظة.', 'Wait for the playlist to appear, or press Add again in a moment.'))
      return
    }
    if (!playlistMode && isVideoPage && !video) {
      setError(t('استنى لحد ما جودات الفيديو تظهر فوق، أو اضغط "Add video" تاني بعد لحظة.', 'Wait for the formats to appear above, or press Add video again in a moment.'))
      return
    }

    setBusy(true)
    try {
      if (playlistMode && playlist) {
        const wholeList = chosen.length === playlist.entries.length && !playlist.truncated
        const subs = subtitleChoice()
        await submitAdd({
          url: target,
          kind: 'video',
          scope: 'playlist',
          playlistTitle: playlist.title,
          playlistCount: playlist.count,
          playlistItems: wholeList ? null : chosen,
          selector:
            mode === 'audio'
              ? audioFormat === 'native'
                ? 'bestaudio[ext=m4a]/bestaudio'
                : 'bestaudio/best'
              : qualitySelector(playlistQuality),
          formatLabel: `${
            mode === 'audio'
              ? audioFormat === 'native'
                ? t('صوت أصلي', 'Original audio')
                : `${AUDIO_LABEL[audioFormat]} ${audioBitrate}k`
              : qualityLabel(playlistQuality)
          } · ${
            wholeList && playlist.countExact
              ? t(`${playlist.count} فيديو`, `${playlist.count} videos`)
              : t(
                  `${chosen.length} من ${playlist.countExact ? playlist.count : `${playlist.count}+`}`,
                  `${chosen.length} of ${playlist.countExact ? playlist.count : `${playlist.count}+`}`
                )
          }`,
          extractAudioTo: mode === 'audio' && audioFormat !== 'native' ? audioFormat : null,
          audioBitrateKbps: mode === 'audio' && audioFormat !== 'native' ? audioBitrate : null,
          subtitleLangs: subs.langs,
          subtitleAuto: subs.includeAuto
        })
      } else if (isVideoPage && video && lecture) {
        await submitAdd({
          url: target,
          kind: 'video',
          scope: 'single',
          selector: lecturePlan.selector,
          formatLabel: t(
            `محاضرة 1080p${lecturePlan.subtitleLangs?.length ? ` · ${lecturePlan.subtitleLangs.join('+')}` : ''}`,
            `Lecture 1080p${lecturePlan.subtitleLangs?.length ? ` · ${lecturePlan.subtitleLangs.join('+')}` : ''}`
          ),
          subtitleLangs: lecturePlan.subtitleLangs,
          subtitleAuto: lecturePlan.subtitleAuto,
          transcribe: true,
          folder: lecturePlan.folder
        })
      } else if (isVideoPage && video) {
        const option = video.formats[selected] ?? video.formats[0]
        const subs = subtitleChoice()
        if (mode === 'audio') {
          await submitAdd({
            url: target,
            kind: 'video',
            scope: 'single',
            selector: audioFormat === 'native' ? 'bestaudio[ext=m4a]/bestaudio' : 'bestaudio/best',
            formatLabel: audioFormat === 'native' ? 'Audio only (original)' : undefined,
            extractAudioTo: audioFormat === 'native' ? null : audioFormat,
            audioBitrateKbps: audioFormat === 'native' ? null : audioBitrate,
            subtitleLangs: subs.langs,
            subtitleAuto: subs.includeAuto
          })
        } else {
          await submitAdd({
            url: target,
            kind: 'video',
            scope: 'single',
            selector: option?.selector,
            formatLabel: option?.label,
            extractAudioTo: option?.label.includes('MP3') ? 'mp3' : null,
            audioBitrateKbps: option?.label.includes('MP3') ? 192 : null,
            subtitleLangs: subs.langs,
            subtitleAuto: subs.includeAuto
          })
        }
      } else {
        await submitAdd({
          url: target,
          kind: 'file',
          transcribe: transcribe || lecture,
          folder: lecture ? lecturePlan.folder : null
        })
      }
      setUrl('')
      setStartAt('')
      setTranscribe(false)
      setLecture(false)
      setCourse('')
      setVideo(null)
      setPlaylist(null)
      setPlaylistOpen(false)
    } catch (err) {
      setError(localize(err instanceof Error ? err.message : String(err), lang))
    } finally {
      setBusy(false)
    }
  }

  const allChosen = playlist ? chosen.length === playlist.entries.length && !playlist.truncated : false
  const buttonLabel =
    busy && !video && !playlist
      ? t('بنشوف…', 'Checking…')
      : playlistMode
        ? t(
            `نزّل القائمة (${playlist ? (allChosen ? playlist.count : chosen.length) : '…'})`,
            `Add playlist (${playlist ? (allChosen ? playlist.count : chosen.length) : '…'})`
          )
        : isVideoPage
          ? mode === 'audio'
            ? t(`نزّل الصوت (${AUDIO_LABEL[audioFormat]})`, `Add audio (${AUDIO_LABEL[audioFormat]})`)
            : t('نزّل الفيديو', 'Add video')
          : t('نزّل', 'Add download')

  const canSubmit = playlistMode ? Boolean(playlist) && chosen.length > 0 : isVideoPage ? Boolean(video) : true

  return (
    <form className="addbar" onSubmit={submit}>
      <div className="addbar-row">
        <div className="input-wrap">
          <input
            className="url-input"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={t(
              'حط لينك — فيديو يوتيوب، قائمة تشغيل، PDF، ملف مضغوط، برنامج…',
              'Paste a link — a YouTube video, a playlist, a PDF, a zip, an installer…'
            )}
            spellCheck={false}
            autoFocus
          />
          {isVideoPage && (
            <span className="tag">{playlistMode ? (shape.container === 'channel' ? 'channel' : 'playlist') : 'video'}</span>
          )}
        </div>
        <label
          className="start-at-field"
          title={t(
            'وقت البداية بالتوقيت المحلي. سيبها فاضية لو عايز ينزل على طول.',
            'Local start time. Leave blank to add without a schedule.'
          )}
        >
          <ClockIcon />
          <input
            className="start-at"
            type="datetime-local"
            value={startAt}
            onChange={(event) => setStartAt(event.target.value)}
            aria-label={t('وقت البداية', 'Start at')}
          />
          {!startAt && <span className="start-at-hint">{t('وقت البداية', 'Start time')}</span>}
        </label>
        <button
          className="primary"
          type="submit"
          disabled={busy || !url.trim() || !canSubmit}
          title={
            isVideoPage && !canSubmit
              ? 'This is a video page: it needs yt-dlp and its format or playlist list'
              : undefined
          }
        >
          {buttonLabel}
        </button>
        <label
          className="check transcribe-box"
          title={t(
            'بعد ما ينزّل، يعمل .srt ونص على الجهاز من غير ما يطلع حاجة على النت',
            'When the download finishes, write an .srt and a text file on this machine. Nothing is uploaded.'
          )}
        >
          <input type="checkbox" checked={transcribe} onChange={(event) => setTranscribe(event.target.checked)} />
          {t('تفريغ', 'Transcript')}
        </label>
        <button
          type="button"
          className={`ghost small lecture-toggle ${lecture ? 'on' : ''}`}
          onClick={() => setLecture((value) => !value)}
          title={t(
            'إعداد جاهز للمحاضرات: 1080p، ترجمة، تفريغ، وفولدر باسم الكورس',
            'A ready-made setting for lectures: 1080p, subtitles, a transcript and a folder named after the course'
          )}
        >
          <FolderIcon />
          {t('بروفايل محاضرة', 'Lecture profile')}
        </button>
        {!isVideoPage && (
          <button
            type="button"
            className="ghost small sniff-open"
            onClick={() => onSniff(url.trim())}
            disabled={busy || !url.trim()}
            title={t('اعرض كل ملفات الصفحة دي قبل ما تنزّل حاجة', 'List every file on this page before downloading anything')}
          >
            <SniffIcon />
            {t('صيّاد الميديا', 'Media sniffer')}
          </button>
        )}
      </div>

      {lecture && (
        <div className="lecture-row">
          <FolderIcon />
          <label className="opt-label" htmlFor="nazzel-course">
            {t('اسم الكورس', 'Course name')}
          </label>
          <input
            id="nazzel-course"
            className="url-input course-input"
            value={course}
            onChange={(event) => setCourse(event.target.value)}
            placeholder={t('مثال: مقدمة في الشبكات', 'e.g. Introduction to Networks')}
            spellCheck={false}
          />
          <span className="muted">
            {t(
              `هينزل في فولدر «${lecturePlan.folder}» بجودة 1080p، ومعاه الترجمة لو موجودة، وبعدها تفريغ .srt ونص.`,
              `Saves into the folder "${lecturePlan.folder}" at 1080p, with the subtitles when the video has them, then an .srt and a text file.`
            )}
          </span>
        </div>
      )}

      {isVideoPage && video && !playlistMode && (
        <div className="opts">
          <div className="mode-switch">
            <button
              type="button"
              className={`mode-btn ${mode === 'video' ? 'on' : ''}`}
              onClick={() => setMode('video')}
            >
              <VideoIcon />
              {t('فيديو', 'Video')}
            </button>
            <button
              type="button"
              className={`mode-btn ${mode === 'audio' ? 'on' : ''}`}
              onClick={() => setMode('audio')}
            >
              <MusicIcon />
              {t('صوت بس', 'Audio only')}
            </button>
          </div>

          <div className="video-meta">
            <span className="video-title">{video.title}</span>
            <span className="muted">
              {video.uploader ?? video.extractor}
              {video.durationSeconds ? ` · ${duration(video.durationSeconds)}` : ''}
            </span>
          </div>

          {mode === 'video' ? (
            <select
              className="format-select"
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {video.formats.map((option, index) => (
                <option key={`${option.selector}-${index}`} value={index}>
                  {option.label} — {option.detail}
                </option>
              ))}
            </select>
          ) : (
            <div className="audio-row">
              <select
                className="format-select"
                value={audioFormat}
                onChange={(event) => {
                  const next = event.target.value as AudioFormat
                  setAudioFormat(next)
                  if (next !== 'native' && !AUDIO_BITRATES[next].includes(audioBitrate)) {
                    setAudioBitrate(192)
                  }
                }}
              >
                {audioFormats.map((format) => (
                  <option key={format} value={format}>
                    {format === 'native' ? t('الأصلي — من غير إعادة ترميز', 'Original — no re-encoding') : AUDIO_LABEL[format]}
                  </option>
                ))}
              </select>
              {audioFormat !== 'native' && (
                <select
                  className="format-select bitrate"
                  value={audioBitrate}
                  onChange={(event) => setAudioBitrate(Number(event.target.value))}
                >
                  {AUDIO_BITRATES[audioFormat].map((bitrate) => (
                    <option key={bitrate} value={bitrate}>
                      {bitrate} kbps
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>
      )}

      {isVideoPage && !playlistMode && tracks.length > 0 && (
        <div className="subs-row">
          <CaptionsIcon />
          <label className="opt-label" htmlFor="nazzel-subs">
            {t('الترجمة', 'Subtitles')}
          </label>
          <select
            id="nazzel-subs"
            className="format-select subs-select"
            value={subtitleKey}
            onChange={(event) => setSubtitleKey(event.target.value)}
          >
            <option value="">{t('من غير ترجمة', 'No subtitles')}</option>
            {manualTracks.length > 0 && (
              <optgroup label={t('ترجمة جاهزة', 'Ready-made tracks')}>
                {manualTracks.map((track) => (
                  <option key={`m-${track.code}`} value={track.code}>
                    {track.name} ({track.code})
                  </option>
                ))}
              </optgroup>
            )}
            {autoTracks.length > 0 && (
              <optgroup label={t('تلقائية — جودتها أقل', 'Automatic — lower quality')}>
                {autoTracks.map((track) => (
                  <option key={`a-${track.code}`} value={`auto:${track.code}`}>
                    {track.name} ({track.code})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <span className="muted subs-note">{t('بتنزل ملف جنب الفيديو', 'Saved as a file beside the video')}</span>
        </div>
      )}

      {isVideoPage && !playlistMode && video && tracks.length === 0 && (
        <div className="subs-row">
          <CaptionsIcon />
          <span className="muted">{t('الفيديو ده مفيهوش ترجمة متاحة.', 'This video has no subtitles available.')}</span>
        </div>
      )}

      {shape.hasList && !playlistMode && (
        <div className="list-prompt">
          <ListIcon />
          <span>
            {t(
              'الرابط ده جوه قائمة تشغيل. هنزّل الفيديو اللي انت فاتحه بس.',
              'This link sits inside a playlist. Only the video you opened will be downloaded.'
            )}
          </span>
          <button type="button" className="link" onClick={() => setPlaylistOpen(true)}>
            {t('افتح القائمة وأختار منها', 'Open the playlist and pick from it')}
          </button>
        </div>
      )}

      {playlistMode && playlist && (
        <div className="playlist-panel">
          <div className="playlist-head">
            <ListIcon />
            <strong className="playlist-title">{playlist.title}</strong>
            <span className="muted">
              {playlist.countExact
                ? t(`${playlist.count} فيديو`, `${playlist.count} videos`)
                : t(`أكتر من ${playlist.count} فيديو`, `More than ${playlist.count} videos`)}
              {playlist.uploader ? ` · ${playlist.uploader}` : ''}
            </span>
          </div>

          <div className="playlist-mode">
            <div className="mode-switch">
              <button
                type="button"
                className={`mode-btn ${mode === 'video' ? 'on' : ''}`}
                onClick={() => setMode('video')}
              >
                <VideoIcon />
                {t('فيديو', 'Video')}
              </button>
              <button
                type="button"
                className={`mode-btn ${mode === 'audio' ? 'on' : ''}`}
                onClick={() => setMode('audio')}
              >
                <MusicIcon />
                {t('صوت بس', 'Audio only')}
              </button>
            </div>
            {mode === 'video' && (
              <div className="audio-row">
                <select
                  className="format-select"
                  value={playlistQuality}
                  onChange={(event) => setPlaylistQuality(event.target.value as PlaylistQuality)}
                  title={t('الجودة لكل فيديو في القائمة', 'The quality for every video in the playlist')}
                >
                  {PLAYLIST_QUALITIES.map((quality) => (
                    <option key={quality} value={quality}>
                      {qualityLabel(quality)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {mode === 'audio' && (
              <div className="audio-row">
                <select
                  className="format-select"
                  value={audioFormat}
                  onChange={(event) => {
                    const next = event.target.value as AudioFormat
                    setAudioFormat(next)
                    if (next !== 'native' && !AUDIO_BITRATES[next].includes(audioBitrate)) setAudioBitrate(192)
                  }}
                >
                  {audioFormats.map((format) => (
                    <option key={format} value={format}>
                      {format === 'native' ? t('الأصلي — من غير إعادة ترميز', 'Original — no re-encoding') : AUDIO_LABEL[format]}
                    </option>
                  ))}
                </select>
                {audioFormat !== 'native' && (
                  <select
                    className="format-select bitrate"
                    value={audioBitrate}
                    onChange={(event) => setAudioBitrate(Number(event.target.value))}
                  >
                    {AUDIO_BITRATES[audioFormat].map((bitrate) => (
                      <option key={bitrate} value={bitrate}>
                        {bitrate} kbps
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          <div className="playlist-actions">
            <label className="check">
              <input
                type="checkbox"
                checked={allChosen}
                onChange={() => setChosen(allChosen ? [] : playlist.entries.map((entry) => entry.index))}
              />
              {t('القائمة كلها', 'The whole playlist')}
            </label>
            <button
              type="button"
              className="ghost small"
              onClick={() => setChosen(playlist.entries.map((entry) => entry.index))}
            >
              {t('اختار الكل', 'Select all')}
            </button>
            <button type="button" className="ghost small" onClick={() => setChosen([])}>
              {t('ولا واحد', 'None')}
            </button>
            <span className="muted">
              {t(`مختار ${chosen.length}`, `${chosen.length} chosen`)}
              {playlist.truncated ? t(` من أول ${playlist.entries.length}`, ` of the first ${playlist.entries.length}`) : ''}
            </span>
          </div>

          <ul className="playlist-items">
            {playlist.entries.map((entry) => (
              <li key={`${entry.index}-${entry.id ?? entry.title}`}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chosen.includes(entry.index)}
                    onChange={() => toggleItem(entry.index)}
                  />
                  <span className="pl-index">{entry.index}</span>
                  <span className="pl-title">{entry.title}</span>
                  {entry.durationSeconds ? <span className="muted">{duration(entry.durationSeconds)}</span> : null}
                </label>
              </li>
            ))}
          </ul>

          {playlist.truncated && (
            <div className="muted pl-note">
              {t(
                `بنعرض أول ${playlist.entries.length} بس. لو نزّلت القائمة كلها هتجيلك كاملة — بس الشوفة هنا للأول بس.`,
                `Only the first ${playlist.entries.length} are shown here. Downloading the whole playlist still brings every video; this list is just a preview.`
              )}
            </div>
          )}

          <div className="subs-row">
            <CaptionsIcon />
            <label className="opt-label" htmlFor="nazzel-pl-subs">
              {t('الترجمة', 'Subtitles')}
            </label>
            <select
              id="nazzel-pl-subs"
              className="format-select subs-select"
              value={subtitleKey}
              onChange={(event) => setSubtitleKey(event.target.value)}
            >
              <option value="">{t('من غير ترجمة', 'No subtitles')}</option>
              {manualTracks.map((track) => (
                <option key={`pl-m-${track.code}`} value={track.code}>
                  {track.name} ({track.code})
                </option>
              ))}
              {autoTracks.map((track) => (
                <option key={`pl-a-${track.code}`} value={`auto:${track.code}`}>
                  {t(`تلقائي — ${track.name} (${track.code})`, `Automatic — ${track.name} (${track.code})`)}
                </option>
              ))}
            </select>
            <span className="muted subs-note">
              {mode === 'video'
                ? t('الجودة اللي تختارها بتنطبق على كل فيديو في القائمة', 'The quality you pick applies to every video in the playlist')
                : t('القائمة بتنزل صوت بس', 'The playlist downloads as audio only')}
            </span>
          </div>
        </div>
      )}

      {error && <div className="inline-error">{error}</div>}
    </form>
  )
}
