import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { startServer } from './test-server.mjs'
import { HttpDownload } from '../src/main/engine/http-download.ts'
import { DownloadRateLimiter, normalizeRateLimits } from '../src/main/engine/rate-limit.ts'

for (const kind of ['global', 'host']) {
  test(`${kind} cap is shared by a segmented transfer and a single-stream transfer`, async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'nazzel-rate-'))
    const server = await startServer({ size: 128 * 1024 })
    const limiter = new DownloadRateLimiter()
    limiter.setLimits(normalizeRateLimits(kind === 'global' ? { globalKiBps: 128 } : { hostsKiBps: { '127.0.0.1': 128 } }))
    try {
      const start = performance.now()
      const result = await Promise.all(['file.bin', 'norange.bin'].map((file) => new HttpDownload({
        url: `${server.base}/${file}`, destDir: dir, connections: 4, rateLimiter: limiter
      }).run()))
      assert.ok(performance.now() - start >= 1775, 'two simultaneous files should take roughly two seconds under the shared cap')
      assert.deepEqual(await readFile(result[0].filePath), await readFile(result[1].filePath))
      assert.equal((await readFile(result[0].filePath)).length, 128 * 1024)
    } finally {
      await server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
}

test('host cap and global cap both apply; cancellation breaks a long wait promptly', async () => {
  const limiter = new DownloadRateLimiter()
  limiter.setLimits(normalizeRateLimits({ globalKiBps: 100, hostsKiBps: { 'A.example': 10, 'bad/path': 100 } }))
  assert.equal(limiter.maxChunk('a.example'), 1280)
  assert.equal(limiter.maxChunk('b.example'), 12800)
  await limiter.acquire('a.example', 1280, () => false)
  let stop = false
  const waiting = limiter.acquire('a.example', 1280, () => stop)
  stop = true
  assert.equal(await waiting, false)
})
