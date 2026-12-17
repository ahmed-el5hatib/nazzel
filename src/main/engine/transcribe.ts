import { spawn } from 'node:child_process'
import * as fsp from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { looksDegenerate, parseWhisperProgress, transcriptPaths, wavArgs, whisperArgs } from '../../shared/transcribe.js'
import { bi } from '../../shared/i18n-error.js'

export interface TranscribeInput {
  mediaPath: string
  /** Needed to turn any video or audio into the 16 kHz mono wav whisper reads. */
  ffmpegPath: string | null
  whisperPath: string
  modelPath: string
  /** A language code, or null to let whisper decide. */
  language: string | null
  onLog?: (line: string) => void
  /** Whisper's own percentage, when it reports one. */
  onProgress?: (percent: number) => void
}

export interface TranscribeResult {
  srt: string
  txt: string
  /** Whisper locked onto one phrase; the text is not a transcript of anything. */
  degenerate: boolean
}

/**
 * Transcribe a finished download on this machine.
 *
 * ffmpeg extracts the audio to a temporary wav, whisper writes an .srt and a
 * .txt beside the media, and the temporary wav is deleted whatever happens.
 * Nothing leaves the machine: neither step talks to a network.
 */
export async function transcribeMedia(input: TranscribeInput): Promise<TranscribeResult> {
  if (!input.ffmpegPath) {
    throw new Error(bi('ffmpeg مش موجود، وهو اللي بيحوّل الصوت قبل التفريغ. ثبّته من Settings.', 'ffmpeg is not installed, and it is what turns the audio into the format the transcriber reads. Install it in Settings.'))
  }
  const { srt, txt, base } = transcriptPaths(input.mediaPath)
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nazzel-whisper-'))
  const wav = path.join(workDir, 'audio.wav')
  const outBase = path.join(workDir, path.basename(base))

  try {
    await run(input.ffmpegPath, wavArgs(input.mediaPath, wav), input.onLog)
    await run(
      input.whisperPath,
      whisperArgs({ modelPath: input.modelPath, wavPath: wav, outBase, language: input.language }),
      input.onLog,
      input.onProgress
    )
    const text = await fsp.readFile(`${outBase}.txt`, 'utf8').catch(() => '')
    // Both files are written even when the text is garbage: the person can see
    // for themselves what whisper heard, and the row says it is not reliable.
    await fsp.copyFile(`${outBase}.srt`, srt)
    await fsp.copyFile(`${outBase}.txt`, txt)
    return { srt, txt, degenerate: looksDegenerate(text) }
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true })
  }
}

function run(
  command: string,
  args: string[],
  onLog?: (line: string) => void,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    let stderr = ''
    const report = (text: string): void => {
      if (!onProgress) return
      for (const line of text.split(/\r?\n/)) {
        const percent = parseWhisperProgress(line)
        if (percent !== null) onProgress(percent)
      }
    }
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      onLog?.(text.trim())
      report(text)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderr = `${stderr}${text}`.slice(-4000)
      const line = text.trim()
      if (line) onLog?.(line)
      report(text)
    })
    child.on('error', (err) => reject(new Error(`${path.basename(command)}: ${err.message}`)))
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${path.basename(command)} خرج بـ${code}. ${stderr.trim().split('\n').slice(-2).join(' ')}`))
    })
  })
}
