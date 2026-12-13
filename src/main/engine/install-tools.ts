import * as fs from 'node:fs'
import * as fsp from 'node:fs/promises'
import * as path from 'node:path'
import * as zlib from 'node:zlib'
import { httpRequest } from './http.js'
import {
  modelFile,
  modelUrl,
  whisperArchiveName,
  whisperBinaryName,
  WHISPER_RELEASE_BASE,
  type TranscribeModel
} from '../../shared/transcribe.js'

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

/**
 * Install whisper.cpp and one model into the app's own tools directory.
 *
 * The build archive carries a pile of test binaries; only the command line tool
 * and the shared libraries it loads are kept, which is what makes this a 10 MB
 * download instead of a 100 MB one.
 */
export async function installWhisper(
  toolsDir: string,
  modelsDir: string,
  model: TranscribeModel,
  onProgress?: InstallProgress
): Promise<{ whisperPath: string; modelPath: string }> {
  const archive = whisperArchiveName(process.platform, process.arch)
  const url = `${WHISPER_RELEASE_BASE}/${archive}`
  const dir = path.join(toolsDir, 'whisper')
  const download = path.join(toolsDir, archive)
  await downloadFile(url, download, onProgress)

  const entries = archive.endsWith('.zip')
    ? extractZipEntries(download, whisperEntryFilter(process.platform))
    : extractTarGz(download, whisperEntryFilter(process.platform))

  await fsp.rm(dir, { recursive: true, force: true })
  await fsp.mkdir(dir, { recursive: true })
  for (const [name, data] of entries) {
    // The archives wrap everything in one top folder; it is not wanted here.
    const relative = name.split('/').slice(1).join('/')
    if (!relative) continue
    const target = path.join(dir, relative)
    await fsp.mkdir(path.dirname(target), { recursive: true })
    await fsp.writeFile(target, data)
    if (!WINDOWS) await fsp.chmod(target, 0o755)
  }
  await fsp.rm(download, { force: true })

  const whisperPath = path.join(dir, whisperBinaryName(process.platform))
  if (!fs.existsSync(whisperPath)) {
    throw new Error('whisper-cli was not found inside the downloaded archive')
  }

  await fsp.mkdir(modelsDir, { recursive: true })
  const modelPath = path.join(modelsDir, modelFile(model))
  if (!fs.existsSync(modelPath)) await downloadFile(modelUrl(model), modelPath, onProgress)
  return { whisperPath, modelPath }
}

/**
 * Which files out of a whisper.cpp build archive are worth keeping: the command
 * line tool, the shared libraries it loads, and nothing else. The Windows
 * archive carries its files under `Release/` and its libraries as `.dll`; the
 * Linux one carries them under a folder named after the build and uses `.so`.
 */
export function whisperEntryFilter(platform: NodeJS.Platform): (name: string) => boolean {
  const binary = whisperBinaryName(platform).toLowerCase()
  return (name: string): boolean => {
    const base = path.basename(name).toLowerCase()
    if (!base) return false
    if (base === binary) return true
    if (base.endsWith('.dll')) return true
    return /^lib(whisper|ggml).*\.so/.test(base)
  }
}

/**
 * Minimal tar reader over a gzipped archive: 512-byte headers, names in the
 * header, size in octal, data padded to the next block. Enough for a build
 * archive of a few dozen files, without adding a dependency.
 */
export function extractTarGz(tarPath: string, predicate: (name: string) => boolean): Map<string, Buffer> {
  const raw = zlib.gunzipSync(fs.readFileSync(tarPath))
  const result = new Map<string, Buffer>()
  // The build archive ships libwhisper.so -> libwhisper.so.1.9.6 as symlinks,
  // and the binary asks the loader for the short name. A copy is enough.
  const links: Array<{ name: string; target: string }> = []
  let offset = 0
  while (offset + 512 <= raw.length) {
    const header = raw.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break
    const name = header.toString('utf8', 0, 100).replace(/\0.*$/, '')
    const sizeField = header.toString('utf8', 124, 136).replace(/\0.*$/, '').trim()
    const size = Number.parseInt(sizeField, 8) || 0
    const type = String.fromCharCode(header[156] || 48)
    const dataStart = offset + 512
    if (type === '0' && predicate(name)) {
      result.set(name, Buffer.from(raw.subarray(dataStart, dataStart + size)))
    } else if (type === '2' && predicate(name)) {
      links.push({ name, target: header.toString('utf8', 157, 257).replace(/\0.*$/, '') })
    }
    offset = dataStart + Math.ceil(size / 512) * 512
  }
  for (const link of links) {
    const sibling = path.posix.join(path.posix.dirname(link.name), link.target)
    const data = result.get(link.target) ?? result.get(sibling)
    if (data) result.set(link.name, data)
  }
  return result
}
