import * as fs from 'node:fs'
import * as fsp from 'node:fs/promises'
import * as path from 'node:path'
import * as zlib from 'node:zlib'
import { httpRequest } from './http.js'

export type InstallProgress = (received: number, total: number | null) => void

const WINDOWS = process.platform === 'win32'

export async function downloadFile(
  url: string,
  destination: string,
  onProgress?: InstallProgress
): Promise<void> {
  const res = await httpRequest(url, { timeoutMs: 60_000 })
  const status = res.statusCode ?? 0
  if (status >= 400) {
    res.resume()
    throw new Error(`HTTP ${status} while downloading ${url}`)
  }
  const total = res.headers['content-length'] ? Number(res.headers['content-length']) : null
  await fsp.mkdir(path.dirname(destination), { recursive: true })
  const tmp = `${destination}.part`
  const out = fs.createWriteStream(tmp)
  let received = 0
  try {
    for await (const chunk of res) {
      received += chunk.length
      if (!out.write(chunk)) {
        await new Promise((resolve) => out.once('drain', resolve))
      }
      onProgress?.(received, total)
    }
  } finally {
    await new Promise((resolve) => out.end(resolve))
  }
  await fsp.rename(tmp, destination)
}

/** Install yt-dlp into the app's tools directory. */
export async function installYtDlp(toolsDir: string, onProgress?: InstallProgress): Promise<string> {
  const name = WINDOWS ? 'yt-dlp.exe' : 'yt-dlp'
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${name}`
  const target = path.join(toolsDir, name)
  await downloadFile(url, target, onProgress)
  if (!WINDOWS) await fsp.chmod(target, 0o755)
  return target
}

/** Install ffmpeg (and ffprobe) into the app's tools directory. */
export async function installFfmpeg(toolsDir: string, onProgress?: InstallProgress): Promise<string> {
  if (!WINDOWS) {
    throw new Error('Automatic ffmpeg install is only wired up for Windows; install it with your package manager.')
  }
  const zipUrl = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
  const zipPath = path.join(toolsDir, 'ffmpeg-download.zip')
  await downloadFile(zipUrl, zipPath, onProgress)
  const wanted = new Set(['ffmpeg.exe', 'ffprobe.exe'])
  const extracted = extractZipEntries(zipPath, (entry) => {
    const base = path.basename(entry).toLowerCase()
    return wanted.has(base) && entry.toLowerCase().includes('/bin/')
  })
  await fsp.mkdir(toolsDir, { recursive: true })
  for (const [entryName, data] of extracted) {
    const target = path.join(toolsDir, path.basename(entryName))
    await fsp.writeFile(target, data)
  }
  await fsp.rm(zipPath, { force: true })
  const ffmpegPath = path.join(toolsDir, 'ffmpeg.exe')
  if (!fs.existsSync(ffmpegPath)) throw new Error('ffmpeg was not found inside the downloaded archive')
  return ffmpegPath
}

/**
 * Minimal ZIP reader: returns the uncompressed bytes of every entry whose
 * name passes the predicate. Enough for pulling two .exe files out of a build
 * archive, without adding a dependency.
 */
export function extractZipEntries(zipPath: string, predicate: (name: string) => boolean): Map<string, Buffer> {
  const buffer = fs.readFileSync(zipPath)
  const result = new Map<string, Buffer>()

  let eocd = -1
  for (let i = buffer.length - 22; i >= 0 && i > buffer.length - 66_000; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not a zip file (no end-of-central-directory record)')

  const entryCount = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)

  for (let i = 0; i < entryCount; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const uncompressedSize = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength)
    offset += 46 + nameLength + extraLength + commentLength

    if (!predicate(name)) continue

    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)

    if (method === 0) {
      result.set(name, Buffer.from(raw))
    } else if (method === 8) {
      result.set(name, zlib.inflateRawSync(raw, { maxOutputLength: uncompressedSize + 1024 }))
    }
  }

  return result
}
