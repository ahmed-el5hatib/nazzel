import { memo } from 'react'
import type { ReactElement } from 'react'
import type { Job } from '../../../main/engine/types'
import { bytes, eta, percent, relativeTime, speed } from '../lib/format'
import { localize, useI18n } from '../lib/i18n'
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  DownIcon,
  FileIcon,
  FolderIcon,
  PauseIcon,
  PlayIcon,
  RetryIcon,
  StopIcon,
  TrashIcon,
  VideoIcon,
  MusicIcon,
  CaptionsIcon,
  ListIcon
} from './Icons'

interface Props {
  job: Job
  onPause: (id: string) => void
  onResume: (id: string) => void
  onCancel: (id: string) => void
  onRemove: (id: string) => void
  onReveal: (id: string) => void
  onTranscribe: (id: string) => void
  onRedownload: (id: string) => void
}

/**
 * Colour is never the only signal: every state carries its own icon and its own
 * label as well. Amber waits, blue works, green finished, red failed or stopped,
 * grey paused.
 */
const STATUS: Record<
  Job['status'],
  { label: [string, string]; tone: 'amber' | 'blue' | 'green' | 'red' | 'grey'; icon: ReactElement }
> = {
  queued: { label: ['في الانتظار', 'Waiting'], tone: 'amber', icon: <ClockIcon /> },
  probing: { label: ['بيتصل', 'Connecting'], tone: 'blue', icon: <ClockIcon /> },
  downloading: { label: ['بيتحمّل', 'Downloading'], tone: 'blue', icon: <DownIcon /> },
  paused: { label: ['متوقف مؤقتًا', 'Paused'], tone: 'grey', icon: <PauseIcon /> },
  processing: { label: ['بيجهّز', 'Processing'], tone: 'blue', icon: <ClockIcon /> },
  completed: { label: ['خلص', 'Finished'], tone: 'green', icon: <CheckIcon /> },
  error: { label: ['فشل', 'Failed'], tone: 'red', icon: <AlertIcon /> },
  canceled: { label: ['اتوقف', 'Stopped'], tone: 'red', icon: <StopIcon /> }
}

function JobRow({ job, onPause, onResume, onCancel, onRemove, onReveal, onTranscribe, onRedownload }: Props) {
  const { lang, t } = useI18n()
  // A queue file written by another version can carry a status this window does
  // not know. One unknown row must not take the whole window down with it.
  const status = STATUS[job.status] ?? STATUS.error
  const progress = percent(job)
  const running = job.status === 'downloading' || job.status === 'probing' || job.status === 'processing'
  const paused = job.status === 'paused'
  const failed = job.status === 'error'
  // A job read back from an older state file can arrive without these, and one
  // undefined row used to take the whole window down.
  const subtitleCount = job.subtitleFiles?.length ?? 0
  const transcriptCount = job.transcriptFiles?.length ?? 0

  return (
    <div className={`job ${job.status}`}>
      <div className={`job-icon ${job.kind}`}>{job.kind === 'video' ? <VideoIcon /> : <FileIcon />}</div>

      <div className="job-main">
        <div className="job-title-row">
          <span className="job-title" title={job.title}>
            {job.title || job.url}
          </span>
          <span className={`pill ${status.tone}`} title={job.status}>
            <span className="pill-icon">{status.icon}</span>
            <span className="pill-ar">{t(...status.label)}</span>
          </span>
        </div>
        <div className="job-sub">
          <span className="host">{job.host}</span>
          {job.formatLabel && <span className="dot">·</span>}
          {job.formatLabel && <span>{job.formatLabel}</span>}
          {job.extractAudioTo ? (
            <span className="job-tag">
              <MusicIcon />
              {job.extractAudioTo.toUpperCase()}
              {job.audioBitrateKbps ? ` ${job.audioBitrateKbps}k` : ''}
            </span>
          ) : null}
          {job.scope === 'playlist' ? (
            <span className="job-tag">
              <ListIcon />
              {job.fileCount
                ? t(`${job.fileCount} ملف`, `${job.fileCount} files`)
                : t(`${job.playlistCount ?? 0} فيديو`, `${job.playlistCount ?? 0} videos`)}
            </span>
          ) : null}
          {subtitleCount > 0 ? (
            <span className="job-tag">
              <CaptionsIcon />
              {subtitleCount === 1 ? t('ترجمة', 'subtitle') : t(`${subtitleCount} ترجمة`, `${subtitleCount} subtitles`)}
              {job.subtitleLangs?.length ? ` ${job.subtitleLangs.join('+')}` : ''}
            </span>
          ) : null}
          {transcriptCount > 0 && !job.transcriptWarning ? (
            <span className="job-tag">
              <CaptionsIcon />
              {t('نص + srt', 'text + srt')}
            </span>
          ) : null}
          {/* A transcript that failed or came back unusable is a button, not a
              dead label: the download is fine, and re-running it costs nothing. */}
          {job.transcriptWarning ? (
            <button
              type="button"
              className="job-tag warn retry-transcript"
              title={localize(job.transcriptWarning, lang)}
              onClick={() => onTranscribe(job.id)}
            >
              <CaptionsIcon />
              {transcriptCount === 0
                ? t('تفريغ فشل — جرّب تاني', 'transcript failed — retry')
                : t('تفريغ مش واضح — جرّب تاني', 'transcript unreadable — retry')}
            </button>
          ) : null}
          {job.totalBytes ? <span className="dot">·</span> : null}
          {job.totalBytes ? <span>{bytes(job.totalBytes)}</span> : null}
          {job.kind === 'file' && running && job.connections > 1 ? (
            <>
              <span className="dot">·</span>
              <span>{job.connections} connections</span>
            </>
          ) : null}
          {job.status === 'completed' && job.finishedAt ? (
            <>
              <span className="dot">·</span>
              <span>{relativeTime(job.finishedAt, lang)}</span>
            </>
          ) : null}
          {failed && job.error ? <span className="job-error">{localize(job.error, lang)}</span> : null}
        </div>
        {job.note && !failed ? <div className="job-note">{localize(job.note, lang)}</div> : null}

        {(running || paused) && (
          <div className="bar-row">
            <div className="bar">
              <div
                className={`bar-fill ${paused ? 'paused' : ''} ${
                  (job.status === 'processing' && job.transcriptProgress == null) || !job.totalBytes
                    ? 'indeterminate'
                    : ''
                }`}
                style={{
                  width: `${
                    job.status === 'processing' && job.transcriptProgress != null
                      ? job.transcriptProgress
                      : progress
                  }%`
                }}
              />
            </div>
            <span className="bar-label">
              {job.status === 'processing'
                ? job.transcribe
                  ? job.transcriptProgress != null
                    ? t(
                        `التفريغ شغّال على الجهاز — ${job.transcriptProgress}%`,
                        `Transcribing on this machine — ${job.transcriptProgress}%`
                      )
                    : t(
                        'التفريغ بيشتغل على الجهاز دلوقتي — المحاضرة الطويلة بتاخد وقت أطول من التحميل',
                        'Transcribing on this machine — a long recording takes longer than the download did'
                      )
                  : t('بيجهّز الملف…', 'Finishing the file…')
                : job.totalBytes
                  ? `${bytes(job.downloadedBytes)} / ${bytes(job.totalBytes)} · ${progress.toFixed(0)}%`
                  : t(`${bytes(job.downloadedBytes)} · الحجم مش معروف`, `${bytes(job.downloadedBytes)} · size unknown`)}
            </span>
          </div>
        )}
      </div>

      <div className="job-meta">
        {running && <span className="job-speed">{speed(job.speed) || '…'}</span>}
        {running && <span className="job-eta">{eta(job.etaSeconds)}</span>}
        {job.status === 'queued' && job.startAt && job.startAt > Date.now() && (
          <span className="job-start" title={t('وقت بداية محدّد', 'Scheduled start')}>
            بيبدأ {new Date(job.startAt).toLocaleString()}
          </span>
        )}
        {job.status === 'completed' && !job.alreadyDownloaded ? (
          <span className="job-done">{t('اتحفظ', 'Saved')}</span>
        ) : null}
        {/* The library found this file already in the folder and downloaded
            nothing, so the row must not claim a download happened. */}
        {job.status === 'completed' && job.alreadyDownloaded ? (
          <span
            className="job-done already-here"
            title={t(
              'الملف ده كان موجود في المجلد قبل كده، فمفيش حاجة اتنزّلت تاني.',
              'This file was already in the folder, so nothing was downloaded again.'
            )}
          >
            {t('موجود بالفعل', 'already here')}
          </span>
        ) : null}
      </div>

      <div className="job-actions">
        {running && (
          <button className="icon-btn" title={t('وقّف مؤقتًا', 'Pause')} onClick={() => onPause(job.id)}>
            <PauseIcon />
          </button>
        )}
        {(paused || failed) && (
          <button className="icon-btn" title={failed ? t('جرّب تاني', 'Retry') : t('كمّل', 'Resume')} onClick={() => onResume(job.id)}>
            {failed ? <RetryIcon /> : <PlayIcon />}
          </button>
        )}
        {job.status === 'completed' && (
          <button className="icon-btn" title={t('وريه في الفولدر', 'Show in folder')} onClick={() => onReveal(job.id)}>
            <FolderIcon />
          </button>
        )}
        {/* A finished row whose file is gone, or one someone wants a second copy
            of: the row goes back to work with the same folder and quality. */}
        {(job.status === 'completed' || job.status === 'canceled' || job.status === 'error') && (
          <button
            className="icon-btn"
            title={t('نزّله تاني', 'Download again')}
            onClick={() => onRedownload(job.id)}
          >
            <RetryIcon />
          </button>
        )}
        {running && (
          <button className="icon-btn danger" title={t('اقفل التحميل', 'Cancel')} onClick={() => onCancel(job.id)}>
            <TrashIcon />
          </button>
        )}
        {!running && (
          <button className="icon-btn" title={t('شيل من القائمة', 'Remove')} onClick={() => onRemove(job.id)}>
            <TrashIcon />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * A list can hold hundreds of rows, and the window receives a fresh list five
 * times a second while anything is downloading. Every row object is rebuilt on
 * each of those pushes, so identity says nothing; compare what a row actually
 * draws instead, and a row that did not change is not drawn again.
 */
function sameRow(prev: Props, next: Props): boolean {
  if (
    prev.onPause !== next.onPause ||
    prev.onResume !== next.onResume ||
    prev.onCancel !== next.onCancel ||
    prev.onRemove !== next.onRemove ||
    prev.onReveal !== next.onReveal ||
    prev.onTranscribe !== next.onTranscribe ||
    prev.onRedownload !== next.onRedownload
  ) {
    return false
  }
  const a = prev.job
  const b = next.job
  return (
    a.id === b.id &&
    a.status === b.status &&
    a.title === b.title &&
    a.downloadedBytes === b.downloadedBytes &&
    a.totalBytes === b.totalBytes &&
    a.speed === b.speed &&
    a.etaSeconds === b.etaSeconds &&
    a.finishedAt === b.finishedAt &&
    a.filePath === b.filePath &&
    a.error === b.error &&
    a.note === b.note &&
    a.alreadyDownloaded === b.alreadyDownloaded &&
    a.transcriptWarning === b.transcriptWarning &&
    a.transcriptFiles === b.transcriptFiles &&
    a.subtitleFiles === b.subtitleFiles &&
    a.mediaFiles === b.mediaFiles
  )
}

export default memo(JobRow, sameRow)
