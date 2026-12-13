import { httpRequest } from './http.js'
import { kindOfMime, kindOfUrl, pageTitleOf, sniffPageMedia } from '../../shared/page-media.js'
import type { SniffResult } from '../../shared/ipc.js'
import { bi } from '../../shared/i18n-error.js'

export interface SniffOptions {
  limit?: number
  maxBytes?: number
  timeoutMs?: number
}

/** A page is markup; anything past this is not a list worth reading. */
const MAX_PAGE_BYTES = 4 * 1024 * 1024

/**
 * Fetch a page and list what can be downloaded from it.
 *
 * This is the only part that touches the network. The rules about what counts
 * as a file live in the shared parser, so they are tested without it.
 */
export async function sniffPage(rawUrl: string, options: SniffOptions = {}): Promise<SniffResult> {
  const maxBytes = options.maxBytes ?? MAX_PAGE_BYTES
  const response = await httpRequest(rawUrl, {
    headers: {
      Accept: 'text/html,application/xhtml+xml;q=0.9,application/pdf;q=0.8,*/*;q=0.7',
      'Accept-Language': 'ar,en;q=0.8'
    },
    timeoutMs: options.timeoutMs ?? 20_000
  })
  const status = response.statusCode ?? 0
  const contentType = (response.headers['content-type'] as string | undefined) ?? null
  const finalUrl = response.finalUrl || rawUrl

  if (status >= 400) {
    response.resume()
    throw new Error(bi(`الصفحة ردّت بـ${status} — مفيش حاجة أطلّعها من هنا`, `The page answered ${status}, so there is nothing to list here`))
  }

  const mime = contentType?.split(';')[0].trim().toLowerCase() ?? ''
  const isPage = !mime || mime === 'text/html' || mime === 'application/xhtml+xml'

  if (!isPage) {
    // A direct link to a file: the sniffer found the one thing on it.
    const kind = kindOfUrl(finalUrl) ?? kindOfMime(mime)
    response.resume()
    if (!kind) {
      throw new Error(bi('الرابط ده مش صفحة HTML ولا ملف نعرف نحفظه', 'That link is neither an HTML page nor a file Nazzel knows how to save'))
    }
    return {
      pageUrl: rawUrl,
      finalUrl,
      title: null,
      contentType,
      direct: {
        url: finalUrl,
        kind,
        name: nameOf(finalUrl),
        source: 'link',
        label: null
      },
      items: [],
      truncated: false
    }
  }

  const body = await readBody(response, maxBytes)
  // The header wins, then the page's own meta tag: an Arabic page served as
  // windows-1256 without a header would otherwise arrive as mojibake.
  const html = decode(body.bytes, charsetOf(contentType) ?? charsetIn(peek(body.bytes)))
  return {
    pageUrl: rawUrl,
    finalUrl,
    title: pageTitleOf(html),
    contentType,
    direct: null,
    items: sniffPageMedia(html, finalUrl, { limit: options.limit }),
    truncated: body.truncated
  }
}

/** The first few kilobytes as latin1, enough to read a meta charset declaration. */
function peek(bytes: Uint8Array): string {
  return Buffer.from(bytes.subarray(0, 4096)).toString('latin1')
}

function charsetOf(contentType: string | null): string | null {
  if (!contentType) return null
  const match = /charset\s*=\s*"?([^";]+)"?/i.exec(contentType)
  return match ? match[1].trim().toLowerCase() : null
}

function charsetIn(html: string): string | null {
  const match = /<meta[^>]+charset\s*=\s*["']?([a-z0-9_-]+)/i.exec(html)
  return match ? match[1].toLowerCase() : null
}

function decode(bytes: Uint8Array, charset: string | null): string {
  for (const label of [charset, 'utf-8']) {
    if (!label) continue
    try {
      return new TextDecoder(label).decode(bytes)
    } catch {
      /* an unknown label falls through to the next one */
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

function nameOf(url: string): string {
  try {
    const parsed = new URL(url)
    const last = parsed.pathname.split('/').filter(Boolean).pop()
    return last ? decodeURIComponent(last) : parsed.hostname
  } catch {
    return url
  }
}

/** Read at most `maxBytes` of the body and stop; a page must never fill memory. */
function readBody(
  response: Awaited<ReturnType<typeof httpRequest>>,
  maxBytes: number
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let truncated = false
    response.on('data', (chunk: Buffer) => {
      if (truncated) return
      const room = maxBytes - size
      if (chunk.length >= room) {
        chunks.push(chunk.subarray(0, room))
        size = maxBytes
        truncated = true
        response.destroy()
        resolve({ bytes: Buffer.concat(chunks), truncated })
        return
      }
      chunks.push(chunk)
      size += chunk.length
    })
    response.on('end', () => resolve({ bytes: Buffer.concat(chunks), truncated }))
    response.on('error', (err) => reject(err))
  })
}
