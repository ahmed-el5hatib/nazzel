import * as path from 'node:path'
import { httpRequest, filenameFromDisposition } from './http.js'
import type { ProbeResult } from './types.js'
import { extensionForMime, sanitizeFilename } from './util.js'

export interface ProbeOptions {
  headers?: Record<string, string>
  timeoutMs?: number
}

function totalFromContentRange(value: string | string[] | undefined): number | null {
  const header = Array.isArray(value) ? value[0] : value
  if (!header) return null
  const match = /\/(\d+)\s*$/.exec(header)
  return match ? Number(match[1]) : null
}

/**
 * Ask the server what it is serving: size, whether it honours byte ranges,
 * the real file name and the content type. One request, one byte read.
 */
export async function probeUrl(url: string, options: ProbeOptions = {}): Promise<ProbeResult> {
  const res = await httpRequest(url, {
    headers: { Range: 'bytes=0-0', ...options.headers },
    timeoutMs: options.timeoutMs ?? 30_000
  })

  const status = res.statusCode ?? 0
  const headers = res.headers
  let totalBytes: number | null = null
  let ranges = false

  if (status === 206) {
    ranges = true
    totalBytes = totalFromContentRange(headers['content-range'])
    res.resume()
  } else if (status === 200) {
    const length = headers['content-length']
    totalBytes = length ? Number(length) : null
    ranges = false
    // The body is not wanted: closing the socket is the fastest way out.
    res.destroy()
  } else if (status === 416) {
    // Range not satisfiable: an empty file, or a server that dislikes bytes=0-0.
    const fromRange = totalFromContentRange(headers['content-range'])
    totalBytes = fromRange ?? 0
    ranges = fromRange !== null
    res.resume()
  } else if (status >= 400) {
    res.resume()
    const reason = res.statusMessage ? ` ${res.statusMessage}` : ''
    throw new Error(`HTTP ${status}${reason} — the server refused the request`)
  } else {
    res.resume()
  }

  const contentType = (Array.isArray(headers['content-type'])
    ? headers['content-type'][0]
    : headers['content-type']) ?? null

  let filename = filenameFromDisposition(headers['content-disposition'])
  if (!filename) {
    try {
      const pathname = new URL(res.url || url).pathname
      const base = path.posix.basename(pathname)
      if (base && base !== '/' && base !== '.') filename = base
    } catch {
      /* ignore */
    }
  }
  if (filename) filename = sanitizeFilename(filename)
  if (filename && !path.extname(filename)) {
    const ext = extensionForMime(contentType)
    if (ext) filename += ext
  }

  const etag = (Array.isArray(headers.etag) ? headers.etag[0] : headers.etag) ?? null
  const lastModified =
    (Array.isArray(headers['last-modified']) ? headers['last-modified'][0] : headers['last-modified']) ?? null
  const contentEncoding =
    (Array.isArray(headers['content-encoding'])
      ? headers['content-encoding'][0]
      : headers['content-encoding']) ?? null

  return {
    finalUrl: res.url || url,
    totalBytes,
    ranges,
    contentType,
    filename,
    etag,
    lastModified,
    contentEncoding
  }
}
