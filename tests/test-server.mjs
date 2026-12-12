// A small HTTP server used by the engine tests. It can throttle, drop
// connections, ignore byte ranges and record exactly what it was asked for.
import http from 'node:http'
import crypto from 'node:crypto'
import { once } from 'node:events'

export function makePayload(size, seed = 7) {
  const buf = Buffer.allocUnsafe(size)
  let x = seed >>> 0
  for (let i = 0; i < size; i++) {
    x = (x * 1664525 + 1013904223) >>> 0
    buf[i] = (x >>> 24) & 0xff
  }
  return buf
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function startServer(options = {}) {
  const {
    size = 4 * 1024 * 1024,
    bytesPerSec = 0,
    seed = 7,
    etag = '"v1"'
  } = options

  const payload = makePayload(size, seed)
  const log = []
  const state = { active: 0, maxActive: 0, flakyDropped: false }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const entry = {
      path: url.pathname,
      method: req.method,
      range: req.headers.range ?? null,
      startedAt: Date.now(),
      endedAt: null,
      bytes: 0,
      status: null
    }
    log.push(entry)
    res.on('close', () => {
      if (entry.endedAt === null) entry.endedAt = Date.now()
    })
    res.on('finish', () => {
      if (entry.endedAt === null) entry.endedAt = Date.now()
    })

    const body = (buf, status = 200, headers = {}) => {
      entry.status = status
      res.writeHead(status, headers)
      return sendBody(res, buf, entry)
    }

    if (url.pathname === '/missing') {
      entry.status = 404
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('not here')
      return
    }

    if (url.pathname === '/html') {
      return body(Buffer.from('<html><body>a page, not a file</body></html>'), 200, {
        'Content-Type': 'text/html; charset=utf-8'
      })
    }

    if (url.pathname === '/redirect.bin') {
      entry.status = 302
      res.writeHead(302, { Location: '/file.bin' })
      res.end()
      return
    }

    if (url.pathname === '/named') {
      return body(Buffer.from('named file payload'), 200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': "attachment; filename*=UTF-8''na%C3%AFve%20report%3A%20final.bin"
      })
    }

    if (url.pathname === '/chunked.bin') {
      entry.status = 200
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      return sendBody(res, payload, entry, true)
    }

    if (url.pathname === '/flaky.bin') {
      const range = parseRange(entry.range, payload.length)
      if (!state.flakyDropped) {
        state.flakyDropped = true
        entry.status = 200
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(payload.length)
        })
        res.write(payload.subarray(0, 128 * 1024))
        entry.bytes = 128 * 1024
        setTimeout(() => res.destroy(), 50)
        return
      }
      entry.status = 200
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(payload.length)
      })
      return sendBody(res, payload, entry)
    }

    if (url.pathname === '/norange.bin' || url.pathname === '/file.bin') {
      const allowRanges = url.pathname === '/file.bin'
      const range = allowRanges ? parseRange(entry.range, payload.length) : null
      if (range && allowRanges) {
        const slice = payload.subarray(range.start, range.end + 1)
        entry.status = 206
        res.writeHead(206, {
          'Content-Type': 'application/octet-stream',
          'Content-Range': `bytes ${range.start}-${range.end}/${payload.length}`,
          'Content-Length': String(slice.length),
          'Accept-Ranges': 'bytes',
          ETag: etag
        })
        return sendBody(res, slice, entry)
      }
      entry.status = 200
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(payload.length),
        'Accept-Ranges': allowRanges ? 'bytes' : 'none',
        ETag: etag
      })
      return sendBody(res, payload, entry)
    }

    entry.status = 404
    res.writeHead(404)
    res.end()
  })

  async function sendBody(res, buf, entry, chunked = false) {
    state.active++
    state.maxActive = Math.max(state.maxActive, state.active)
    const chunkSize = chunked ? 32 * 1024 : 64 * 1024
    let offset = 0
    try {
      while (offset < buf.length) {
        if (res.destroyed || res.writableEnded) break
        const end = Math.min(offset + chunkSize, buf.length)
        const piece = buf.subarray(offset, end)
        const ok = res.write(piece)
        entry.bytes += piece.length
        offset = end
        if (!ok) await once(res, 'drain')
        if (bytesPerSec) await sleep((piece.length / bytesPerSec) * 1000)
      }
      if (!res.destroyed) res.end()
      if (entry.endedAt === null) entry.endedAt = Date.now()
    } catch {
      /* client went away */
    } finally {
      state.active--
    }
  }

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  return {
    port,
    base: `http://127.0.0.1:${port}`,
    payload,
    hash: sha256(payload),
    log,
    state,
    reset() {
      log.length = 0
      state.maxActive = 0
    },
    close: () => new Promise((resolve) => server.close(resolve))
  }
}

function parseRange(header, total) {
  if (!header) return null
  const match = /bytes=(\d*)-(\d*)/.exec(header)
  if (!match) return null
  const start = match[1] ? Number(match[1]) : 0
  const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1
  if (start > end || start >= total) return null
  return { start, end }
}
