import type { DownloadRateLimiter } from './rate-limit.js'
import { bi } from '../../shared/i18n-error.js'
import * as fsp from 'node:fs/promises'
import * as path from 'node:path'
import type { FileHandle } from 'node:fs/promises'
import * as zlib from 'node:zlib'
import { httpRequest } from './http.js'
import { probeUrl } from './probe.js'
import type { ProgressUpdate } from './types.js'
import { delay, humanBytes, sanitizeFilename, uniquePath } from './util.js'
import { roomFor } from '../../shared/disk-space.js'

/** Below this size a file is not worth splitting: the overhead wins. */
const MIN_SEGMENT_BYTES = 512 * 1024
const STATE_VERSION = 1
const STATE_INTERVAL_MS = 250

interface Segment {
  start: number
  end: number
  done: number
}

interface StateFile {
  version: number
  url: string
  finalUrl: string
  total: number | null
  etag: string | null
  filename: string
  connections: number
  mode: 'segmented' | 'single'
  segments: Segment[]
  updated: number
}

export class CanceledError extends Error {
  constructor() {
    super('Canceled')
    this.name = 'CanceledError'
  }
}

class RangeUnsupportedError extends Error {
  constructor() {
    super('The server stopped honouring byte ranges')
    this.name = 'RangeUnsupportedError'
  }
}

export interface HttpDownloadOptions {
  url: string
  destDir: string
  filename?: string | null
  /** How many parallel connections (byte ranges) to use. */
  connections?: number
  headers?: Record<string, string>
  onProgress?: (update: ProgressUpdate) => void
  onLog?: (line: string) => void
  /** Called once the server has told us the name and size. */
  onStart?: (info: { filename: string; totalBytes: number | null; resumable: boolean }) => void
  /**
   * When true, a response that is an HTML page is a hard failure instead of a
   * file. Set for URLs that are known video pages: saving their HTML is never
   * what the person asked for.
   */
  rejectHtml?: boolean
  rateLimiter?: DownloadRateLimiter
  timeoutMs?: number
  /**
   * Free bytes on the device holding the destination. The default asks the
   * filesystem; tests pass their own so the refusal can be exercised without
   * filling a real disk.
   */
  freeSpace?: (dir: string) => Promise<number | null>
}

export interface DownloadOutcome {
  filePath: string
  paused: boolean
  totalBytes: number | null
  resumable: boolean
}

/**
 * A segmented HTTP/HTTPS downloader with resume.
 *
 * The file is split into byte ranges, one per connection, and every range is
 * fetched with its own HTTP request. Progress for each range is written to a
 * small state file next to the partial download, so an interrupted download
 * continues from where it stopped instead of starting again.
 */
export class HttpDownload {
  private readonly url: string
  private readonly destDir: string
  private readonly requestedName: string | null
  private readonly connections: number
  private readonly headers: Record<string, string>
  private readonly onProgress?: (update: ProgressUpdate) => void
  private readonly onLog?: (line: string) => void
  private readonly onStart?: (info: { filename: string; totalBytes: number | null; resumable: boolean }) => void
  private readonly rejectHtml: boolean
  private readonly timeoutMs: number

  private readonly rateLimiter: DownloadRateLimiter | undefined
  private readonly freeSpace: (dir: string) => Promise<number | null>
  private finalUrl = ''
  private finalPath = ''
  private partPath = ''
  private statePath = ''
  private total: number | null = null
  private segments: Segment[] = []
  private mode: 'segmented' | 'single' = 'single'
  private rangesSupported = false

  private downloaded = 0
  private samples: Array<{ t: number; bytes: number }> = []
  private lastEmit = 0
  private lastError: string | null = null

  private paused = false
  private canceled = false
  private probeEtag: string | null = null

  constructor(options: HttpDownloadOptions) {
    this.url = options.url
    this.rateLimiter = options.rateLimiter
    this.destDir = options.destDir
    this.requestedName = options.filename ?? null
    this.connections = Math.max(1, Math.min(32, options.connections ?? 8))
    this.headers = options.headers ?? {}
    this.onProgress = options.onProgress
    this.onLog = options.onLog
    this.onStart = options.onStart
    this.rejectHtml = options.rejectHtml ?? false
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.freeSpace = options.freeSpace ?? freeBytesIn
  }

  get destination(): string {
    return this.finalPath
  }

  get resumable(): boolean {
    return this.mode === 'segmented' && this.rangesSupported
  }

  pause(): void {
    this.paused = true
  }

  cancel(): void {
    this.canceled = true
  }

  async run(): Promise<DownloadOutcome> {
    const probe = await probeUrl(this.url, { headers: this.headers, timeoutMs: this.timeoutMs })
    this.finalUrl = probe.finalUrl
    this.total = probe.totalBytes
    this.rangesSupported = probe.ranges
    this.probeEtag = probe.etag

    if (this.rejectHtml && (probe.contentType ?? '').toLowerCase().includes('text/html')) {
      throw new Error(
        'The server answered with a web page, not a file. This is a video page, so it has to go ' +
          'through yt-dlp — the plain downloader cannot fetch it.'
      )
    }

    const name = sanitizeFilename(
      this.requestedName || probe.filename || defaultNameFromUrl(this.url)
    )
    this.finalPath = uniquePath(path.join(this.destDir, name))
    this.partPath = `${this.finalPath}.nzlpart`
    this.statePath = `${this.finalPath}.nzlpart.json`
    await fsp.mkdir(this.destDir, { recursive: true })

    const canSegment =
      probe.ranges &&
      this.total !== null &&
      this.total >= MIN_SEGMENT_BYTES * 2 &&
      !probe.contentEncoding

    const resumeState = canSegment ? await this.loadState() : null

    if (canSegment) {
      this.mode = 'segmented'
      this.segments = resumeState?.segments ?? this.planSegments(this.total as number)
      this.downloaded = this.segments.reduce((sum, seg) => sum + seg.done, 0)
      if (resumeState) {
        this.log(`resuming ${this.segments.filter((s) => s.done > 0).length} partial range(s)`)
      }
    } else {
      this.mode = 'single'
      this.segments = [{ start: 0, end: (this.total ?? 1) - 1, done: 0 }]
      this.downloaded = 0
      if (probe.contentEncoding) this.log(`server compressed the response (${probe.contentEncoding})`)
      else if (!probe.ranges) this.log('server does not support resume; downloading in one stream')
    }

    this.onStart?.({
      filename: path.basename(this.finalPath),
      totalBytes: this.total,
      resumable: canSegment
    })

    // Nothing has been written yet: the part file is opened below. Refusing here
    // costs a sentence instead of a half file on a full disk.
    await this.checkRoom(this.downloaded)

    // No usable state means nothing in the part file can be trusted: it may be a
    // leftover from a bigger file, and keeping it would leave trailing bytes or
    // fail the size check at the end. Start it again from an empty file.
    const handle = resumeState
      ? await openPartFile(this.partPath)
      : await openFreshPartFile(this.partPath)
    const persist = setInterval(() => {
      void this.saveState()
    }, STATE_INTERVAL_MS)

    let failed: Error | null = null
    try {
      if (this.mode === 'segmented') {
        try {
          await Promise.all(this.segments.map((seg) => this.runSegment(seg, handle)))
        } catch (err) {
          if (!(err instanceof RangeUnsupportedError)) throw err
          // The server answered a ranged request with the whole file: start
          // again in a single stream rather than stitching a broken file.
          this.log('server ignored the range request; falling back to one connection')
          this.mode = 'single'
          this.rangesSupported = false
          this.segments = [{ start: 0, end: (this.total ?? 1) - 1, done: 0 }]
          this.downloaded = 0
          await handle.truncate(0)
          await this.runSingle(handle)
        }
      } else {
        await this.runSingle(handle)
      }
    } catch (err) {
      failed = err instanceof Error ? err : new Error(String(err))
    } finally {
      clearInterval(persist)
    }

    if (this.canceled) {
      await handle.close().catch(() => undefined)
      await cleanup([this.partPath, this.statePath])
      throw new CanceledError()
    }

    if (this.paused && !failed) {
      await this.saveState()
      await handle.close().catch(() => undefined)
      this.emit(true)
      return {
        filePath: this.finalPath,
        paused: true,
        totalBytes: this.total,
        resumable: this.resumable
      }
    }

    if (failed) {
      await this.saveState()
      await handle.close().catch(() => undefined)
      throw failed
    }

    await handle.close()
    this.emit(true)

    if (this.total !== null) {
      const stat = await fsp.stat(this.partPath).catch(() => null)
      if (!stat) throw new Error(bi('الملف اللي نزّلناه اختفى', 'The downloaded file disappeared'))
      if (stat.size !== this.total) {
        throw new Error(`Incomplete download: ${stat.size} of ${this.total} bytes`)
      }
    }

    const destination = uniquePath(this.finalPath)
    await fsp.rename(this.partPath, destination)
    await fsp.rm(this.statePath, { force: true })
    this.finalPath = destination
    this.log(`finished ${path.basename(destination)}`)

    return {
      filePath: destination,
      paused: false,
      totalBytes: this.total,
      resumable: this.resumable
    }
  }

  /**
   * Refuse a download that cannot fit on the destination device.
   *
   * What is already in the part file is not needed again, so a resume is only
   * asked for the bytes it still has to fetch. An unknown size, or a device that
   * will not report its free space, is not a reason to stop.
   */
  private async checkRoom(alreadyOnDisk: number): Promise<void> {
    if (this.total === null || this.total <= 0) return
    const needed = Math.max(0, this.total - Math.max(0, alreadyOnDisk))
    if (needed === 0) return
    const free = await this.freeSpace(this.destDir)
    const room = roomFor(free, needed)
    if (room.ok) return
    const freeBytes = room.freeBytes ?? 0
    this.log(`not enough room: ${humanBytes(freeBytes)} free, ${humanBytes(needed)} needed`)
    throw new Error(
      bi(
        `المساحة مش كفاية: الملف محتاج ${humanBytes(needed)} والمتبقي على الجهاز ${humanBytes(freeBytes)}. فضّي شوية مساحة أو اختار مجلد تاني من الإعدادات.`,
        `There is not enough room: this file needs ${humanBytes(needed)} and the device has ${humanBytes(freeBytes)} free. Free some space, or pick another folder in Settings.`
      )
    )
  }

  private planSegments(total: number): Segment[] {
    const wanted = Math.max(1, Math.min(this.connections, Math.floor(total / MIN_SEGMENT_BYTES)))
    const size = Math.floor(total / wanted)
    return Array.from({ length: wanted }, (_, index) => {
      const start = index * size
      const end = index === wanted - 1 ? total - 1 : (index + 1) * size - 1
      return { start, end, done: 0 }
    })
  }

  private async runSegment(segment: Segment, handle: FileHandle): Promise<void> {
    const length = segment.end - segment.start + 1
    let attempts = 0

    while (segment.done < length) {
      if (this.paused || this.canceled) return
      try {
        await this.streamRange(segment, handle)
        attempts = 0
      } catch (err) {
        if (err instanceof RangeUnsupportedError) throw err
        if (this.paused || this.canceled) return
        attempts++
        this.lastError = (err as Error).message
        if (attempts > 6) {
          throw new Error(`Download failed after ${attempts} attempts: ${this.lastError}`)
        }
        this.log(`connection dropped (${this.lastError}), retrying`)
        await delay(Math.min(400 * attempts, 4000))
      }
    }
  }

  private async streamRange(segment: Segment, handle: FileHandle): Promise<void> {
    const from = segment.start + segment.done
    const length = segment.end - segment.start + 1
    const res = await httpRequest(this.finalUrl, {
      headers: { ...this.headers, Range: `bytes=${from}-${segment.end}` },
      timeoutMs: this.timeoutMs
    })

    if (res.statusCode === 200) {
      res.destroy()
      throw new RangeUnsupportedError()
    }
    if (res.statusCode !== 206) {
      res.resume()
      throw new Error(`HTTP ${res.statusCode} ${res.statusMessage ?? ''}`.trim())
    }

    let position = from
    try {
      for await (const chunk of res) {
        if (this.paused || this.canceled) break
        const buffer = chunk as Buffer
        const remaining = segment.end - position + 1
        const slice = buffer.length > remaining ? buffer.subarray(0, remaining) : buffer
        for await (const part of this.paced(slice)) {
          await handle.write(part, 0, part.length, position)
          position += part.length
          segment.done += part.length
          this.addBytes(part.length)
        }
        if (segment.done >= length) break
      }
    } finally {
      res.destroy()
    }

    if (!this.paused && !this.canceled && segment.done < length) {
      throw new Error('the connection closed before the range was complete')
    }
  }

  private async runSingle(handle: FileHandle): Promise<void> {
    await handle.truncate(0)
    this.downloaded = 0
    this.segments = [{ start: 0, end: (this.total ?? 1) - 1, done: 0 }]

    const res = await httpRequest(this.url, { headers: this.headers, timeoutMs: this.timeoutMs })
    const status = res.statusCode ?? 0
    if (status >= 400) {
      res.resume()
      throw new Error(`HTTP ${status} ${res.statusMessage ?? ''}`.trim())
    }

    const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase()
    let stream: AsyncIterable<Buffer> = res
    if (encoding === 'gzip') stream = res.pipe(zlib.createGunzip())
    else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate())
    else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress())
    else if (this.total === null && res.headers['content-length']) {
      this.total = Number(res.headers['content-length'])
    }

    let position = 0
    try {
      for await (const chunk of stream) {
        if (this.paused || this.canceled) break
        for await (const part of this.paced(chunk)) {
          await handle.write(part, 0, part.length, position)
          position += part.length
          this.addBytes(part.length)
        }
      }
    } finally {
      res.destroy()
    }
  }

  private async *paced(chunk: Buffer): AsyncGenerator<Buffer> {
    const limiter = this.rateLimiter
    if (!limiter) { yield chunk; return }
    const host = new URL(this.url).hostname
    for (let offset = 0; offset < chunk.length && !this.paused && !this.canceled;) {
      const part = chunk.subarray(offset, offset + limiter.maxChunk(host))
      if (!await limiter.acquire(host, part.length, () => this.paused || this.canceled)) return
      yield part
      offset += part.length
    }
  }

  private addBytes(count: number): void {
    this.downloaded += count
    const now = Date.now()
    this.samples.push({ t: now, bytes: this.downloaded })
    while (this.samples.length > 2 && now - this.samples[0].t > 4000) this.samples.shift()
    if (now - this.lastEmit < 200) return
    this.lastEmit = now
    this.emit()
  }

  private speed(): number {
    if (this.samples.length < 2) return 0
    const first = this.samples[0]
    const last = this.samples[this.samples.length - 1]
    const seconds = (last.t - first.t) / 1000
    if (seconds <= 0) return 0
    return Math.max(0, (last.bytes - first.bytes) / seconds)
  }

  private emit(final = false): void {
    if (!this.onProgress) return
    const speed = final ? 0 : this.speed()
    const remaining = this.total !== null ? Math.max(0, this.total - this.downloaded) : null
    this.onProgress({
      downloaded: this.downloaded,
      total: this.total,
      speed,
      etaSeconds: remaining !== null && speed > 0 ? remaining / speed : null,
      connections: this.mode === 'segmented' ? this.segments.length : 1
    })
  }

  private log(line: string): void {
    this.onLog?.(line)
  }

  private async loadState(): Promise<StateFile | null> {
    let raw: string
    try {
      raw = await fsp.readFile(this.statePath, 'utf8')
    } catch {
      return null
    }
    try {
      const state = JSON.parse(raw) as StateFile
      if (state.version !== STATE_VERSION) return null
      if (state.mode !== 'segmented') return null
      if (state.finalUrl !== this.finalUrl && state.url !== this.url) return null
      if (state.total !== this.total) {
        this.log('the file on the server is a different size now; starting again from the beginning')
        return null
      }
      if (state.etag && this.probeEtag && state.etag !== this.probeEtag) {
        this.log('the file changed on the server since the last attempt; starting again from the beginning')
        return null
      }
      const stat = await fsp.stat(this.partPath).catch(() => null)
      if (!stat) return null
      const valid = Array.isArray(state.segments) && state.segments.length > 0 &&
        state.segments.every(
          (seg) =>
            Number.isFinite(seg.start) &&
            Number.isFinite(seg.end) &&
            Number.isFinite(seg.done) &&
            seg.done >= 0 &&
            seg.done <= seg.end - seg.start + 1
        )
      if (!valid) return null
      // The state file is written every few hundred milliseconds and the bytes
      // reach the part file first, so a crash can leave a state that claims more
      // than the file holds. Trusting it would resume past the missing bytes and
      // leave a hole of zeros in the finished file, so every range is cut back to
      // what the file really has and the rest is fetched again.
      let clamped = false
      for (const seg of state.segments) {
        const capacity = Math.max(0, Math.min(seg.done, stat.size - seg.start))
        if (capacity !== seg.done) {
          seg.done = capacity
          clamped = true
        }
      }
      if (clamped) {
        this.log('the partial file was shorter than the resume state claimed; fetching the missing part again')
      }
      return state
    } catch {
      return null
    }
  }

  private async saveState(): Promise<void> {
    if (this.mode !== 'segmented') return
    const state: StateFile = {
      version: STATE_VERSION,
      url: this.url,
      finalUrl: this.finalUrl,
      total: this.total,
      etag: this.probeEtag,
      filename: path.basename(this.finalPath),
      connections: this.segments.length,
      mode: this.mode,
      segments: this.segments,
      updated: Date.now()
    }
    try {
      const tmp = `${this.statePath}.tmp`
      await fsp.writeFile(tmp, JSON.stringify(state), 'utf8')
      await fsp.rename(tmp, this.statePath)
    } catch {
      /* state is an optimisation: never fail a download over it */
    }
  }
}

async function openPartFile(filePath: string): Promise<FileHandle> {
  try {
    return await fsp.open(filePath, 'r+')
  } catch {
    return await fsp.open(filePath, 'w+')
  }
}

async function openFreshPartFile(filePath: string): Promise<FileHandle> {
  return fsp.open(filePath, 'w+')
}

async function cleanup(paths: string[]): Promise<void> {
  await Promise.all(paths.map((p) => fsp.rm(p, { force: true }).catch(() => undefined)))
}

function defaultNameFromUrl(url: string): string {
  try {
    const base = path.posix.basename(new URL(url).pathname)
    if (base && base !== '/') return base
  } catch {
    /* ignore */
  }
  return 'download'
}

/**
 * Free bytes on the device that holds `dir`. `bavail` is what an ordinary user
 * may write, which is the number that matters; a device that cannot answer says
 * so with null rather than with a guess.
 */
async function freeBytesIn(dir: string): Promise<number | null> {
  try {
    const stats = await fsp.statfs(dir)
    const free = Number(stats.bavail) * Number(stats.bsize)
    return Number.isFinite(free) ? free : null
  } catch {
    return null
  }
}
