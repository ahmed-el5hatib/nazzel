/**
 * The decisions behind a local transcript, kept pure so they can be tested.
 *
 * Everything here runs on the machine: ffmpeg turns the finished download into
 * the 16 kHz mono wav whisper wants, whisper writes an .srt and a .txt beside
 * the media, and nothing is uploaded anywhere.
 */

export type TranscribeModel = 'tiny' | 'base' | 'small'

export interface TranscribeModelInfo {
  id: TranscribeModel
  label: string
  /** Download size of the ggml weights, for the settings card. */
  bytes: number
  /** Rough quality note, shown in the picker: Arabic first, then English. */
  note: [string, string]
}

export const TRANSCRIBE_MODELS: TranscribeModelInfo[] = [
  {
    id: 'tiny',
    label: 'Tiny',
    bytes: 77_691_713,
    note: ['أسرع وأقل دقة. كويس لو عايز نظرة سريعة.', 'Fastest, roughest. Fine for a quick look.']
  },
  {
    id: 'base',
    label: 'Base',
    bytes: 147_951_465,
    note: ['الافتراضي. كويس مع الكلام الواضح.', 'The default. Good on clear speech.']
  },
  {
    id: 'small',
    label: 'Small',
    bytes: 487_601_967,
    note: [
      'أحسن مع اللهجات والتسجيلات الهادية، بس أبطأ حوالي تلات مرات.',
      'Better on accents and quiet recordings, about three times slower.'
    ]
  }
]

export const DEFAULT_TRANSCRIBE_MODEL: TranscribeModel = 'base'

/** The whisper.cpp build the installer pins, and the archive each platform gets. */
export const WHISPER_BUILD = 'b5907'
export const WHISPER_RELEASE_BASE = `https://github.com/ggerganov/whisper.cpp/releases/download/${WHISPER_BUILD}`
export const WHISPER_MODEL_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

export function isTranscribeModel(value: unknown): value is TranscribeModel {
  return TRANSCRIBE_MODELS.some((model) => model.id === value)
}

export function modelFile(model: TranscribeModel): string {
  return `ggml-${model}.bin`
}

export function modelUrl(model: TranscribeModel): string {
  return `${WHISPER_MODEL_BASE}/${modelFile(model)}`
}

/** The executable name inside the extracted archive, per platform. */
export function whisperBinaryName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'
}

export function whisperArchiveName(platform: NodeJS.Platform, arch: string): string {
  if (platform === 'win32') return 'whisper-bin-x64.zip'
  if (platform === 'linux') return arch === 'arm64' ? 'whisper-bin-ubuntu-arm64.tar.gz' : 'whisper-bin-ubuntu-x64.tar.gz'
  throw new Error('Automatic whisper install is wired up for Windows and Linux only.')
}

/** ffmpeg's job: mono 16 kHz PCM, which is the only thing whisper accepts. */
export function wavArgs(input: string, output: string): string[] {
  return ['-y', '-i', input, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', output]
}

export interface WhisperArgsInput {
  modelPath: string
  wavPath: string
  /** The output base name; whisper appends .srt and .txt itself. */
  outBase: string
  /** A language code, or null to let whisper decide. */
  language: string | null
}

export function whisperArgs({ modelPath, wavPath, outBase, language }: WhisperArgsInput): string[] {
  return [
    '-m',
    modelPath,
    '-f',
    wavPath,
    '-osrt',
    '-otxt',
    '-of',
    outBase,
    // Without -np whisper prints its own progress table; the app has its own row.
    '-np',
    '-l',
    language && language.trim() ? language.trim() : 'auto'
  ]
}

/** `lecture.mp4` gets `lecture.srt` and `lecture.txt` next to it. */
export function transcriptPaths(mediaPath: string): { srt: string; txt: string; base: string } {
  const base = mediaPath.replace(/\.[^./\\]+$/, '')
  return { srt: `${base}.srt`, txt: `${base}.txt`, base }
}

const TRANSCRIBABLE = new Set([
  'mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'flv', 'ogv', 'wmv', 'mpg', 'mpeg', '3gp',
  'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'wma', 'aiff', 'amr'
])

export function canTranscribe(path: string): boolean {
  const match = /\.([a-z0-9]{1,5})$/i.exec(path)
  return Boolean(match && TRANSCRIBABLE.has(match[1].toLowerCase()))
}

/**
 * Whisper has a known failure on noisy audio: it locks onto one phrase and
 * repeats it for the whole file. Handing that to someone as a transcript is
 * worse than saying the audio could not be read, so it is detected here.
 */
export function looksDegenerate(text: string): boolean {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 6) return false

  const counts = new Map<string, number>()
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1)
  const mostRepeated = Math.max(...counts.values())
  if (mostRepeated >= 5 && mostRepeated / lines.length >= 0.5) return true

  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  if (words.length < 20) return false
  const unique = new Set(words).size
  return unique / words.length < 0.15
}

/**
 * whisper.cpp writes its progress to stderr as "progress =  12%". A long lecture
 * can spend longer transcribing than downloading, and a row that says nothing
 * for twenty minutes reads as stuck.
 */
export function parseWhisperProgress(line: string): number | null {
  const match = /progress\s*=\s*(\d{1,3})\s*%/i.exec(line)
  if (!match) return null
  const value = Number(match[1])
  if (!Number.isFinite(value)) return null
  return Math.min(100, Math.max(0, value))
}
