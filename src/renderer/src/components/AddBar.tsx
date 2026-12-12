import { useEffect, useRef, useState } from 'react'
import type { VideoInfo } from '../../../main/engine/types'
import { duration } from '../lib/format'
import { isVideoUrl } from '../../../shared/video-hosts'

export const VIDEO_URL = { test: (value: string) => isVideoUrl(value) }

interface Props {
  onAdd: (input: { url: string; kind: 'file' | 'video'; selector?: string; formatLabel?: string; extractAudioTo?: 'mp3' | null }) => Promise<void>
  onFetchFormats: (url: string) => Promise<VideoInfo>
  ytDlpReady: boolean
}

export default function AddBar({ onAdd, onFetchFormats, ytDlpReady }: Props) {
  const [url, setUrl] = useState(() => window.nazzel.initialUrl ?? '')
  const [video, setVideo] = useState<VideoInfo | null>(null)
  const [selected, setSelected] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)

  const isVideo = VIDEO_URL.test(url.trim())

  useEffect(() => {
    setVideo(null)
    setSelected(0)
    setError(null)
    if (!isVideo || !ytDlpReady) return
    const id = ++requestId.current
    const timer = setTimeout(async () => {
      try {
        setBusy(true)
        const info = await onFetchFormats(url.trim())
        if (requestId.current === id) setVideo(info)
      } catch (err) {
        if (requestId.current === id) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (requestId.current === id) setBusy(false)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [url, isVideo, ytDlpReady, onFetchFormats])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const target = url.trim()
    if (!target) return
    setError(null)
    if (isVideo && !video) {
      setError(
        ytDlpReady
          ? 'استنى لحد ما جودات الفيديو تظهر فوق، أو اضغط "Add video" تاني بعد لحظة.'
          : 'الرابط ده فيديو، ومحتاج yt-dlp عشان ينزل. ثبّته من Settings الأول — التحميل العادي هينزّل صفحة HTML.'
      )
      return
    }
    setBusy(true)
    try {
      if (isVideo && video) {
        const option = video.formats[selected] ?? video.formats[0]
        await onAdd({
          url: target,
          kind: 'video',
          selector: option?.selector,
          formatLabel: option?.label,
          extractAudioTo: option?.label.includes('MP3') ? 'mp3' : null
        })
      } else {
        await onAdd({ url: target, kind: 'file' })
      }
      setUrl('')
      setVideo(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="addbar" onSubmit={submit}>
      <div className="addbar-row">
        <div className="input-wrap">
          <input
            className="url-input"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="Paste a link — a YouTube video, a PDF, a zip, an installer…"
            spellCheck={false}
            autoFocus
          />
          {isVideo && <span className="tag">video</span>}
        </div>
        <button
          className="primary"
          type="submit"
          disabled={busy || !url.trim() || (isVideo && !video)}
          title={isVideo && !video ? 'This is a video page: it needs yt-dlp and its format list' : undefined}
        >
          {busy && !video ? 'Checking…' : isVideo ? 'Add video' : 'Add download'}
        </button>
      </div>

      {isVideo && video && (
        <div className="addbar-row format-row">
          <div className="video-meta">
            <span className="video-title">{video.title}</span>
            <span className="muted">
              {video.uploader ?? video.extractor}
              {video.durationSeconds ? ` · ${duration(video.durationSeconds)}` : ''}
            </span>
          </div>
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
        </div>
      )}

      {error && <div className="inline-error">{error}</div>}
    </form>
  )
}
