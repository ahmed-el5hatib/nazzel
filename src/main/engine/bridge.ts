import * as http from 'node:http'
import { timingSafeEqual } from 'node:crypto'

/**
 * The bridge between a browser and the app.
 *
 * A browser extension cannot talk to a desktop app without help: either the
 * app registers a native-messaging host in the OS (installer work, per-browser
 * manifest, a fixed extension id), or it listens on loopback and the extension
 * calls it. This is the second one.
 *
 * The rules that keep it from being a hole in the machine:
 *  - bind 127.0.0.1 only, never 0.0.0.0, so nothing off this computer can reach it
 *  - a bearer token the app generates, compared in constant time, on every request
 *  - requests carrying a web origin (http/https) are refused, so a page in the
 *    browser cannot queue downloads behind the user's back
 *  - a small body cap, one endpoint, and no way to read anything back except
 *    "queued" and the app version
 */

export interface BridgeRequest {
  url: string
  kind: 'file' | 'video'
  title: string | null
}

export interface BridgeDeps {
  port: number
  token: string
  version: string
  queue: (request: BridgeRequest) => Promise<{ id: string; title: string }>
}

export interface BridgeHandle {
  port: number
  close: () => Promise<void>
}

const MAX_BODY_BYTES = 8 * 1024
const EXTENSION_ORIGIN = /^(chrome|moz|safari-web|ms-browser)-extension:\/\//i

export function tokenMatches(expected: string, header: string | undefined | null): boolean {
  if (!expected || !header) return false
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  if (!match) return false
  const given = Buffer.from(match[1], 'utf8')
  const want = Buffer.from(expected, 'utf8')
  if (given.length !== want.length) return false
  return timingSafeEqual(given, want)
}

/**
 * A missing Origin is allowed: a local script or curl has none. What is refused
 * is a page origin, which is the only case where a website could be driving us.
 */
export function originAllowed(origin: string | undefined | null): boolean {
  if (!origin) return true
  return EXTENSION_ORIGIN.test(origin)
}

function sendJson(res: http.ServerResponse, status: number, body: unknown, origin?: string): void {
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(payload.length),
    'Cache-Control': 'no-store',
    ...(origin && originAllowed(origin) ? { 'Access-Control-Allow-Origin': origin } : {})
  })
  res.end(payload)
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('That request was too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export function startBridge(deps: BridgeDeps): Promise<BridgeHandle> {
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin as string | undefined
    void handle(req, res, deps, origin).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err)
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: message }, origin)
      else res.end()
    })
  })

  return new Promise<BridgeHandle>((resolve, reject) => {
    const onError = (err: Error): void => reject(err)
    server.once('error', onError)
    server.listen(deps.port, '127.0.0.1', () => {
      server.removeListener('error', onError)
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : deps.port
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done())
            server.closeAllConnections?.()
          })
      })
    })
  })
}

async function handle(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: BridgeDeps,
  origin: string | undefined
): Promise<void> {
  const url = req.url ?? '/'

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...(originAllowed(origin) && origin ? { 'Access-Control-Allow-Origin': origin } : {}),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin'
    })
    res.end()
    return
  }

  if (!originAllowed(origin)) {
    sendJson(res, 403, { ok: false, error: 'This endpoint is only for the Nazzel browser extension' }, origin)
    return
  }

  if (!tokenMatches(deps.token, req.headers.authorization as string | undefined)) {
    sendJson(res, 401, { ok: false, error: 'Wrong or missing token' }, origin)
    return
  }

  if (req.method === 'GET' && url === '/ping') {
    sendJson(res, 200, { ok: true, app: 'nazzel', version: deps.version }, origin)
    return
  }

  if (req.method === 'POST' && url === '/queue') {
    let body: unknown
    try {
      body = JSON.parse(await readBody(req))
    } catch {
      sendJson(res, 400, { ok: false, error: 'Expected a JSON body' }, origin)
      return
    }
    const input = body as { url?: unknown; kind?: unknown; title?: unknown }
    const target = typeof input.url === 'string' ? input.url.trim() : ''
    if (!/^https?:\/\//i.test(target)) {
      sendJson(res, 400, { ok: false, error: 'That does not look like a link (it should start with http or https)' }, origin)
      return
    }
    const kind = input.kind === 'video' ? 'video' : 'file'
    const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim().slice(0, 300) : null
    try {
      const job = await deps.queue({ url: target, kind, title })
      sendJson(res, 202, { ok: true, job }, origin)
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) }, origin)
    }
    return
  }

  sendJson(res, 404, { ok: false, error: 'Not found' }, origin)
}
