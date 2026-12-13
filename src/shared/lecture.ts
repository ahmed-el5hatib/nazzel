/**
 * The lecture profile: one switch that turns a video link into a tidy folder.
 *
 * A course is a folder, every lecture is 1080p, subtitles come along when the
 * video has them, and a local transcript is written beside each file. The
 * decisions live here so they can be tested without a download.
 */

export const LECTURE_QUALITY = '1080'
export const LECTURE_FOLDER_FALLBACK = 'محاضرات'

export interface LectureInput {
  /** What the person typed for the course. */
  course: string
  /** The subtitle codes the video actually offers. */
  subtitleCodes: string[]
}

export interface LecturePreset {
  /** The folder under the download directory, already safe for Windows. */
  folder: string
  /** A yt-dlp format selector for 1080p, falling back to the best available. */
  selector: string
  /** Subtitle codes to fetch, or null when the video has none. */
  subtitleLangs: string[] | null
  /** Arabic and English are taken even when they are auto-generated. */
  subtitleAuto: boolean
  transcribe: boolean
}

const WINDOWS_RESERVED = new Set([
  'con', 'prn', 'aux', 'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`)
])

/**
 * A folder name that survives Windows, macOS and Linux: no separators, no
 * reserved device names, no trailing dots, and never empty.
 */
export function lectureFolder(course: string): string {
  let clean = (course ?? '').trim()
  clean = clean.replace(/[\u0000-\u001f]/g, '')
  clean = clean.replace(/[<>:"/\\|?*]/g, ' ')
  clean = clean.replace(/\s+/g, ' ').trim()
  clean = clean.replace(/^\.+/, '').replace(/[.\s]+$/, '')
  if (!clean) return LECTURE_FOLDER_FALLBACK
  if (WINDOWS_RESERVED.has(clean.toLowerCase())) clean = `${clean}_`
  return clean.slice(0, 80)
}

/** Arabic first, then English, and the automatic tracks only as a last resort. */
export function pickLectureSubtitles(codes: string[]): { langs: string[] | null; includeAuto: boolean } {
  const manual = codes.filter((code) => !code.endsWith('-auto') && !code.endsWith('.auto'))
  const automatic = codes.filter((code) => code.endsWith('-auto') || code.endsWith('.auto'))
  const pick = (list: string[]): string[] =>
    ['ar', 'en']
      .map((wanted) => list.find((code) => code === wanted || code.startsWith(`${wanted}-`) || code.startsWith(`${wanted}.`)))
      .filter((code): code is string => Boolean(code))

  const real = pick(manual)
  if (real.length > 0) return { langs: real, includeAuto: false }
  const auto = pick(automatic)
  if (auto.length > 0) return { langs: auto.map((code) => code.replace(/[.-]auto$/, '')), includeAuto: true }
  return { langs: null, includeAuto: false }
}

export function lecturePreset(input: LectureInput): LecturePreset {
  const subtitles = pickLectureSubtitles(input.subtitleCodes ?? [])
  return {
    folder: lectureFolder(input.course),
    // Height-capped so a 4K upload does not fill a disk; the fallback keeps a
    // video that has nothing above 720p from failing outright.
    selector: `bestvideo[height<=${LECTURE_QUALITY}]+bestaudio/best[height<=${LECTURE_QUALITY}]/best`,
    subtitleLangs: subtitles.langs,
    subtitleAuto: subtitles.includeAuto,
    transcribe: true
  }
}
