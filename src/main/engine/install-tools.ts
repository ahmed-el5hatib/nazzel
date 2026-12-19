import * as fs from 'node:fs'
import * as fsp from 'node:fs/promises'
import * as path from 'node:path'
import * as zlib from 'node:zlib'
import { httpRequest } from './http.js'
import { cachedSha256, isVerifiedTool, recordVerifiedTool, sha256File } from './tool-integrity.js'
import {
  FFMPEG_BTBN_ASSET,
  FFMPEG_BTBN_BASE,
  FFMPEG_BTBN_BUILD,
  FFMPEG_BTBN_CHECKSUMS_URL,
  FFMPEG_GYAN_PACKAGE,
  FFMPEG_GYAN_SHA_URL,
  FFMPEG_GYAN_URL,
  TOOL_DOWNLOAD_POLICY,
  YTDLP_CHECKSUMS_URL,
  YTDLP_LATEST_URL,
  YTDLP_RELEASE_BASE,
  YTDLP_RELEASE_ROOT,
  YTDLP_VERSION,
  assertDownloadUrl,
  checksumEntry,
  checksumFor,
  singleChecksum,
  ytdlpAssetName,
  ytdlpTagFromLocation,
  type DownloadPolicy
} from '../../shared/tool-sources.js'
import {
  modelFile,
  modelUrl,
  whisperArchiveName,
  whisperBinaryName,
  WHISPER_BUILD,
  WHISPER_RELEASE_BASE,
  type TranscribeModel
} from '../../shared/transcribe.js'
import {
  whisperArchivesByDigest,
  whisperBinaryDigest
} from '../../shared/whisper-sources.js'

export type InstallProgress = (received: number, total: number | null) => void

const WINDOWS = process.platform === 'win32'

export interface DownloadOptions {
  onProgress?: InstallProgress
  /**
   * The digest the file has to have before it is put in place. A download that
   * does not match is deleted and nothing is installed.
   */
  expectedSha256?: string
  /** https and host rules. Tool downloads always use the shared policy. */
  policy?: DownloadPolicy
}

/**
 * Download one file into place, over a checked address, with the digest checked
 * before it is allowed to exist under its real name.
 *
 * The bytes land in `<destination>.part`; only a file that matched its published
 * checksum is renamed. A mismatch removes the partial file and throws, so a
 * failed install leaves the previous copy alone instead of half of a new one.
 */
export async function downloadFile(
  url: string,
  destination: string,
  options: DownloadOptions = {}
): Promise<void> {
  const policy = options.policy ?? TOOL_DOWNLOAD_POLICY
  assertDownloadUrl(url, policy)
  const res = await httpRequest(url, { timeoutMs: 60_000, policy })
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
      options.onProgress?.(received, total)
    }
  } catch (err) {
    out.destroy()
    await fsp.rm(tmp, { force: true })
    throw err
  } finally {
    await new Promise((resolve) => out.end(resolve))
  }

  const expected = options.expectedSha256?.toLowerCase()
  if (expected) {
    const actual = await sha256File(tmp)
    if (actual !== expected) {
      await fsp.rm(tmp, { force: true })
      throw new Error(
        `The download from ${new URL(url).host} did not match its published checksum ` +
          `(expected ${expected}, got ${actual}). It was deleted and nothing was installed.`
      )
    }
  }
  await fsp.rename(tmp, destination)
}

/** Fetch a small text file (a checksum list) over the same checked address. */
async function fetchText(url: string, policy: DownloadPolicy, limit = 256 * 1024): Promise<string> {
  assertDownloadUrl(url, policy)
  const res = await httpRequest(url, { timeoutMs: 30_000, policy })
  const status = res.statusCode ?? 0
  if (status >= 400) {
    res.resume()
    throw new Error(`HTTP ${status} while fetching ${url}`)
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of res) {
    size += chunk.length
    if (size > limit) {
      res.destroy()
      throw new Error(`The file at ${url} was larger than a checksum list should be`)
    }
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Install yt-dlp into the app's tools directory.
 *
 * The version is pinned and the URL is built from that tag, so the address is
 * the same every time. The digest comes from the release's own SHA2-256SUMS and
 * is checked before the file is allowed to take its name.
 */
export async function installYtDlp(toolsDir: string, onProgress?: InstallProgress): Promise<string> {
  const asset = ytdlpAssetName(process.platform)
  const url = `${YTDLP_RELEASE_BASE}/${asset}`
  const expected = checksumFor(await fetchText(YTDLP_CHECKSUMS_URL, TOOL_DOWNLOAD_POLICY), asset)
  if (!expected) {
    throw new Error(
      `yt-dlp ${YTDLP_VERSION} does not publish a checksum for ${asset}. Nothing was installed.`
    )
  }
  const target = path.join(toolsDir, asset)
  await downloadFile(url, target, { onProgress, expectedSha256: expected })
  if (!WINDOWS) await fsp.chmod(target, 0o755)
  await recordVerifiedTool(toolsDir, asset, expected, YTDLP_VERSION)
  return target
}

export interface YtDlpReleaseSource {
  /** Where the newest release resolves from; the redirect carries the tag. */
  latestUrl: string
  /** Base for one exact tag: `${releaseRoot}/${tag}`. */
  releaseRoot: string
  policy?: DownloadPolicy
}

const YTDLP_SOURCE: YtDlpReleaseSource = {
  latestUrl: YTDLP_LATEST_URL,
  releaseRoot: YTDLP_RELEASE_ROOT
}

/** Which yt-dlp release is newest right now, read off the redirect it answers. */
export async function newestYtDlpTag(source: YtDlpReleaseSource = YTDLP_SOURCE): Promise<string> {
  const res = await httpRequest(source.latestUrl, {
    method: 'HEAD',
    maxRedirects: 0,
    timeoutMs: 30_000,
    policy: source.policy ?? TOOL_DOWNLOAD_POLICY
  })
  res.resume()
  const tag = ytdlpTagFromLocation(res.headers.location)
  if (!tag) {
    throw new Error('GitHub did not say which yt-dlp release is the newest one. Nothing was installed.')
  }
  return tag
}

/**
 * Install the newest yt-dlp release, verified against that release's own
 * checksum list.
 *
 * The pinned build stays the default; this runs only when it is asked for. The
 * bytes only take the tool's name after the digest matched, so a release that
 * does not answer with what it published leaves the copy already installed
 * exactly as it was.
 */
export async function installYtDlpNewest(
  toolsDir: string,
  onProgress?: InstallProgress,
  source: YtDlpReleaseSource = YTDLP_SOURCE
): Promise<{ path: string; version: string }> {
  const policy = source.policy ?? TOOL_DOWNLOAD_POLICY
  const tag = await newestYtDlpTag(source)
  const asset = ytdlpAssetName(process.platform)
  const base = `${source.releaseRoot}/${encodeURIComponent(tag)}`
  const expected = checksumFor(await fetchText(`${base}/SHA2-256SUMS`, policy), asset)
  if (!expected) {
    throw new Error(`yt-dlp ${tag} does not publish a checksum for ${asset}. Nothing was installed.`)
  }
  const target = path.join(toolsDir, asset)
  await downloadFile(`${base}/${asset}`, target, { onProgress, expectedSha256: expected, policy })
  if (!WINDOWS) await fsp.chmod(target, 0o755)
  await recordVerifiedTool(toolsDir, asset, expected, tag)
  return { path: target, version: tag }
}

interface FfmpegSource {
  name: string
  version: string
  resolve: () => Promise<{ url: string; sha256: string }>
}

/**
 * The pinned archives, smallest first: gyan's essentials build is about 119 MB
 * against BtbN's 206 MB, and both carry the same two executables.
 */
const FFMPEG_SOURCES: FfmpegSource[] = [
  {
    name: 'gyan',
    version: FFMPEG_GYAN_PACKAGE,
    resolve: async () => {
      const sha256 = singleChecksum(await fetchText(FFMPEG_GYAN_SHA_URL, TOOL_DOWNLOAD_POLICY))
      if (!sha256) throw new Error(`no usable digest beside ${FFMPEG_GYAN_PACKAGE}`)
      return { url: FFMPEG_GYAN_URL, sha256 }
    }
  },
  {
    name: 'btbn',
    version: FFMPEG_BTBN_BUILD,
    resolve: async () => {
      const text = await fetchText(FFMPEG_BTBN_CHECKSUMS_URL, TOOL_DOWNLOAD_POLICY)
      // The build number is part of the file name, so the name comes from the
      // checksum list rather than being spelled out twice.
      const entry = checksumEntry(text, FFMPEG_BTBN_ASSET)
      if (!entry) throw new Error(`the ${FFMPEG_BTBN_BUILD} checksums do not list a ${FFMPEG_BTBN_ASSET}`)
      return { url: `${FFMPEG_BTBN_BASE}/${entry.name}`, sha256: entry.sha256 }
    }
  }
]

/**
 * Install ffmpeg (and ffprobe) into the app's tools directory.
 *
 * Both archives are pinned builds. The digest is checked against the archive
 * before a single byte is extracted from it, so a substituted archive never
 * reaches the disk as an executable.
 */
export async function installFfmpeg(toolsDir: string, onProgress?: InstallProgress): Promise<string> {
  if (!WINDOWS) {
    throw new Error(
      'Automatic ffmpeg install is only wired up for Windows; install it with your package manager.'
    )
  }
  const zipPath = path.join(toolsDir, 'ffmpeg-download.zip')
  const failures: string[] = []
  for (const source of FFMPEG_SOURCES) {
    try {
      const { url, sha256 } = await source.resolve()
      await downloadFile(url, zipPath, { onProgress, expectedSha256: sha256 })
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
      const ffmpegPath = path.join(toolsDir, 'ffmpeg.exe')
      if (!fs.existsSync(ffmpegPath)) throw new Error('ffmpeg was not found inside the downloaded archive')
      await recordVerifiedTool(toolsDir, 'ffmpeg.exe', await sha256File(ffmpegPath), source.version)
      return ffmpegPath
    } catch (err) {
      failures.push(`${source.name}: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      await fsp.rm(zipPath, { force: true })
    }
  }
  throw new Error(`ffmpeg could not be fetched and verified. ${failures.join(' | ')}`)
}

export type ToolTrustState = 'missing' | 'verified' | 'unverified'

export interface WhisperTrustOptions {
  platform?: NodeJS.Platform
  arch?: string
  /** The digest the pinned build's whisper-cli has, when the caller knows it. */
  pinnedBinarySha256?: string | null
}

/**
 * Whether the whisper.cpp on disk is a build the app is willing to run.
 *
 * A copy installed before the app recorded digests is recognised by its bytes:
 * if it is exactly the pinned build's whisper-cli, it is the same file the
 * installer would have verified, so it is recorded and used. Anything else -
 * a different build, or a file that changed - is refused, and Settings offers
 * to install it again.
 */
export async function whisperTrust(
  toolsDir: string,
  options: WhisperTrustOptions = {}
): Promise<ToolTrustState> {
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const binary = path.join('whisper', whisperBinaryName(platform))
  const full = path.join(toolsDir, binary)
  if (!fs.existsSync(full)) return 'missing'
  if (await isVerifiedTool(toolsDir, binary)) return 'verified'

  const pinned =
    options.pinnedBinarySha256 !== undefined
      ? options.pinnedBinarySha256
      : whisperBinaryDigest(whisperArchiveName(platform, arch))
  if (!pinned) return 'unverified'
  const actual = await cachedSha256(full)
  if (actual && actual === pinned.toLowerCase()) {
    await recordVerifiedTool(toolsDir, binary, pinned, WHISPER_BUILD)
    return 'verified'
  }
  return 'unverified'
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
 *
 * The build is pinned to one release tag (WHISPER_BUILD), and the archive has to
 * match the digest recorded for it in shared/whisper-sources.ts: whisper.cpp
 * publishes no checksum file, so the number was taken once and written down.
 * An archive with no recorded digest is refused rather than installed.
 */
export interface WhisperInstallSource {
  base: string
  digests: Record<string, string>
  /** https and host rules; the shared policy unless a caller sets its own. */
  policy?: DownloadPolicy
}

const WHISPER_SOURCE: WhisperInstallSource = {
  base: WHISPER_RELEASE_BASE,
  digests: whisperArchivesByDigest()
}

export async function installWhisper(
  toolsDir: string,
  modelsDir: string,
  model: TranscribeModel,
  onProgress?: InstallProgress,
  source: WhisperInstallSource = WHISPER_SOURCE
): Promise<{ whisperPath: string; modelPath: string }> {
  const archive = whisperArchiveName(process.platform, process.arch)
  const url = `${source.base}/${archive}`
  const dir = path.join(toolsDir, 'whisper')
  const download = path.join(toolsDir, archive)
  const expected = source.digests[archive]
  if (!expected) {
    throw new Error(
      `Nazzel has no verified copy of ${archive} for this platform, so nothing was installed.`
    )
  }
  const policy = source.policy ?? TOOL_DOWNLOAD_POLICY
  await downloadFile(url, download, { onProgress, expectedSha256: expected, policy })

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
  // Recorded under its path inside the tools folder, the same way the other two
  // are recorded, so what is on disk can be checked against what was verified.
  await recordVerifiedTool(
    toolsDir,
    path.join('whisper', whisperBinaryName(process.platform)),
    await sha256File(whisperPath),
    `${WHISPER_BUILD} (${archive})`
  )

  await fsp.mkdir(modelsDir, { recursive: true })
  const modelPath = path.join(modelsDir, modelFile(model))
  if (!fs.existsSync(modelPath)) await downloadFile(modelUrl(model), modelPath, { onProgress, policy })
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
