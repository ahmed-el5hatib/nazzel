/**
 * What a page has on it that can be downloaded.
 *
 * The sniffer is a pure function over HTML: the main process fetches the page
 * and this decides what on it is a file. Keeping the rules here means they can
 * be tested against real markup without a browser, a network or Electron.
 *
 * Only known file extensions (or a known media type) are kept. A link to
 * another page is not a download, and queueing one is exactly the mistake the
 * app already guards against: a page URL must never end up as an HTML file in
 * the download folder.
 */

export type MediaKind = 'video' | 'audio' | 'image' | 'pdf' | 'document' | 'archive'

export interface PageMediaItem {
  /** Absolute http(s) URL, fragment removed. */
  url: string
  kind: MediaKind
  /** The name the link itself gives, decoded, for the row and the queue. */
  name: string
  /** Which part of the page it came from. */
  source: 'link' | 'image' | 'media' | 'meta' | 'enclosure'
  /** Whatever the page said about it: link text, alt text, title. */
  label: string | null
}

export interface SniffOptions {
  /** Hard cap on what comes back; a page can list thousands of links. */
  limit?: number
}

export const DEFAULT_SNIFF_LIMIT = 200

const EXTENSION_KINDS: Record<string, MediaKind> = {
  // video
  mp4: 'video',
  m4v: 'video',
  webm: 'video',
  mkv: 'video',
  mov: 'video',
  avi: 'video',
  flv: 'video',
  ogv: 'video',
  wmv: 'video',
  mpg: 'video',
  mpeg: 'video',
  '3gp': 'video',
  // audio
  mp3: 'audio',
  m4a: 'audio',
  aac: 'audio',
  ogg: 'audio',
  oga: 'audio',
  opus: 'audio',
  wav: 'audio',
  flac: 'audio',
  wma: 'audio',
  aiff: 'audio',
  amr: 'audio',
  // images
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  svg: 'image',
  avif: 'image',
  ico: 'image',
  tif: 'image',
  tiff: 'image',
  heic: 'image',
  // pdf
  pdf: 'pdf',
  // documents
  doc: 'document',
  docx: 'document',
  xls: 'document',
  xlsx: 'document',
  ppt: 'document',
  pptx: 'document',
  odt: 'document',
  ods: 'document',
  odp: 'document',
  rtf: 'document',
  txt: 'document',
  csv: 'document',
  epub: 'document',
  mobi: 'document',
  azw3: 'document',
  // archives and installers
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  gz: 'archive',
  tgz: 'archive',
  bz2: 'archive',
  xz: 'archive',
  iso: 'archive',
  dmg: 'archive',
  exe: 'archive',
  msi: 'archive',
  apk: 'archive',
  deb: 'archive',
  rpm: 'archive',
  appimage: 'archive',
  jar: 'archive'
}

const MIME_KINDS: Record<string, MediaKind> = {
  'video/mp4': 'video',
  'video/webm': 'video',
  'video/ogg': 'video',
  'video/quicktime': 'video',
  'video/x-matroska': 'video',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/aac': 'audio',
  'audio/ogg': 'audio',
  'audio/wav': 'audio',
  'audio/x-wav': 'audio',
  'audio/flac': 'audio',
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'image/svg+xml': 'image',
  'image/avif': 'image',
  'application/pdf': 'pdf'
}

/** The kind a file name or a path points at, or null when it is not a file we keep. */
export function kindOfName(nameOrPath: string): MediaKind | null {
  const clean = nameOrPath.split(/[?#]/)[0].toLowerCase()
  const match = /\.([a-z0-9]{1,6})$/.exec(clean)
  if (!match) return null
  return EXTENSION_KINDS[match[1]] ?? null
}

export function kindOfUrl(rawUrl: string): MediaKind | null {
  try {
    const url = new URL(rawUrl)
    const byPath = kindOfName(url.pathname)
    if (byPath) return byPath
    // A download endpoint often names the file in the query instead of the path.
    for (const value of url.searchParams.values()) {
      const byQuery = kindOfName(value)
      if (byQuery) return byQuery
    }
    return null
  } catch {
    return null
  }
}

export function kindOfMime(mime: string | null | undefined): MediaKind | null {
  if (!mime) return null
  return MIME_KINDS[mime.split(';')[0].trim().toLowerCase()] ?? null
}

/** Counts per kind, for the dialog's summary line and for tests. */
export function countByKind(items: PageMediaItem[]): Record<MediaKind, number> {
  const counts: Record<MediaKind, number> = { video: 0, audio: 0, image: 0, pdf: 0, document: 0, archive: 0 }
  for (const item of items) counts[item.kind]++
  return counts
}

/**
 * Read a page and list what can be downloaded from it.
 *
 * Everything here is best effort by nature: a page built entirely by script
 * has nothing in its HTML to find. The result says what the markup offers, and
 * the dialog says so when that is nothing.
 */
export function sniffPageMedia(html: string, pageUrl: string, options: SniffOptions = {}): PageMediaItem[] {
  const limit = Math.max(1, options.limit ?? DEFAULT_SNIFF_LIMIT)
  const base = findBase(html, pageUrl)
  // The map keeps document order: the dialog shows a page in the order the page
  // lists it, which is how the person looking at the page remembers it.
  const found = new Map<string, PageMediaItem & { order: number }>()

  const add = (
    raw: string | null | undefined,
    source: PageMediaItem['source'],
    label: string | null,
    mimeHint: string | null = null,
    order = 0
  ): void => {
    if (found.size >= limit) return
    const absolute = toAbsolute(raw, base)
    if (!absolute) return
    const kind = kindOfUrl(absolute) ?? kindOfMime(mimeHint)
    if (!kind) return
    const existing = found.get(absolute)
    if (existing) {
      if (!existing.label && label) existing.label = label
      return
    }
    found.set(absolute, { url: absolute, kind, name: nameFromUrl(absolute, kind), source, label, order })
  }

  // Anchors carry both the link and the words the page used for it.
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const attrs = parseAttributes(match[1])
    const text = textOf(match[2])
    const label = text || attrs['title'] || attrs['aria-label'] || null
    const at = (match.index ?? 0) * 10
    add(attrs['href'], 'link', label, attrs['type'] ?? null, at)
    for (const [i, lazy] of LAZY_ATTRIBUTES.entries()) add(attrs[lazy], 'link', label, null, at + i + 1)
  }

  for (const match of html.matchAll(/<img\b([^>]*?)\/?>/gi)) {
    const attrs = parseAttributes(match[1])
    const label = attrs['alt'] || attrs['title'] || null
    const at = (match.index ?? 0) * 10
    add(attrs['src'], 'image', label, null, at)
    for (const [i, lazy] of LAZY_ATTRIBUTES.entries()) add(attrs[lazy], 'image', label, null, at + i + 1)
    for (const [i, candidate] of srcsetUrls(attrs['srcset'] ?? attrs['data-srcset'] ?? '').entries()) {
      add(candidate, 'image', label, null, at + i + 1)
    }
  }

  for (const match of html.matchAll(/<video\b([^>]*)>/gi)) {
    const attrs = parseAttributes(match[1])
    const at = (match.index ?? 0) * 10
    add(attrs['src'], 'media', attrs['title'] ?? null, attrs['type'] ?? null, at)
    // The poster is an image of the video, and people do download those.
    add(attrs['poster'], 'image', attrs['title'] ?? null, null, at + 1)
  }

  for (const match of html.matchAll(/<audio\b([^>]*)>/gi)) {
    const attrs = parseAttributes(match[1])
    add(attrs['src'], 'media', attrs['title'] ?? null, attrs['type'] ?? null, (match.index ?? 0) * 10)
  }

  for (const match of html.matchAll(/<source\b([^>]*?)\/?>/gi)) {
    const attrs = parseAttributes(match[1])
    const at = (match.index ?? 0) * 10
    add(attrs['src'], 'media', attrs['title'] ?? null, attrs['type'] ?? null, at)
    for (const [i, candidate] of srcsetUrls(attrs['srcset'] ?? '').entries()) add(candidate, 'image', null, null, at + i + 1)
  }

  for (const match of html.matchAll(/<meta\b([^>]*?)\/?>/gi)) {
    const attrs = parseAttributes(match[1])
    const key = (attrs['property'] ?? attrs['name'] ?? '').toLowerCase()
    if (!META_URL_KEYS.has(key)) continue
    add(attrs['content'], 'meta', attrs['title'] ?? null, attrs['type'] ?? null, (match.index ?? 0) * 10)
  }

  for (const match of html.matchAll(/<link\b([^>]*?)\/?>/gi)) {
    const attrs = parseAttributes(match[1])
    if ((attrs['rel'] ?? '').toLowerCase() !== 'enclosure') continue
    add(attrs['href'], 'enclosure', attrs['title'] ?? null, attrs['type'] ?? null, (match.index ?? 0) * 10)
  }

  return [...found.values()]
    .sort((a, b) => a.order - b.order)
    .slice(0, limit)
    .map(({ order: _order, ...item }) => item)
}

/** The page's own title, decoded, for the dialog header. */
export function pageTitleOf(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)
  const title = match ? textOf(match[1]) : ''
  return title || null
}

const LAZY_ATTRIBUTES = ['data-src', 'data-original', 'data-url', 'data-href', 'data-file', 'data-download']

const META_URL_KEYS = new Set([
  'og:video',
  'og:video:url',
  'og:video:secure_url',
  'og:audio',
  'og:audio:url',
  'og:audio:secure_url',
  'og:image',
  'og:image:url',
  'og:image:secure_url',
  'twitter:image',
  'twitter:player:stream'
])

function findBase(html: string, pageUrl: string): string {
  const match = /<base\b([^>]*?)\/?>/i.exec(html)
  if (!match) return pageUrl
  const href = parseAttributes(match[1])['href']
  const absolute = toAbsolute(href, pageUrl)
  return absolute ?? pageUrl
}

/** Resolve a page-relative reference, and throw away everything that is not a file on the web. */
function toAbsolute(raw: string | null | undefined, base: string): string | null {
  if (!raw) return null
  const value = decodeEntities(raw).trim()
  if (!value) return null
  if (/^(data|javascript|mailto|tel|blob|about|chrome|file):/i.test(value)) return null
  try {
    const url = new URL(value, base)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.hash = ''
    return url.toString()
  } catch {
    return null
  }
}

function nameFromUrl(url: string, kind: MediaKind): string {
  try {
    const parsed = new URL(url)
    const last = parsed.pathname.split('/').filter(Boolean).pop()
    if (last) {
      const decoded = safeDecode(last)
      if (kindOfName(decoded)) return decoded
      // A path segment with no extension: keep the query-named file if there is one.
      for (const value of parsed.searchParams.values()) {
        if (kindOfName(value)) return safeDecode(value)
      }
      return decoded
    }
    return parsed.hostname
  } catch {
    return url
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g
  for (const match of source.matchAll(pattern)) {
    const name = match[1].toLowerCase()
    const value = match[3] ?? match[4] ?? match[5] ?? ''
    if (!(name in attrs)) attrs[name] = value
  }
  return attrs
}

/** Every candidate in a srcset, in the order the page lists them. */
function srcsetUrls(value: string): string[] {
  if (!value.trim()) return []
  return value
    .split(',')
    .map((entry) => entry.trim().split(/\s+/)[0])
    .filter(Boolean)
}

/** Visible words inside an element, with tags and whitespace squeezed out. */
function textOf(fragment: string): string {
  return decodeEntities(fragment.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
}

function decodeEntities(value: string): string {
  if (!value.includes('&')) return value
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, body: string) => {
    const lower = body.toLowerCase()
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
    return named[lower] ?? whole
  })
}
