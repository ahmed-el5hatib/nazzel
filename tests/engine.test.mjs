import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { startServer, sha256 } from './test-server.mjs'
import { HttpDownload } from '../src/main/engine/http-download.ts'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-test-'))
const sha256File = async (file) => sha256(await fs.readFile(file))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

test('downloads a file from a server that does not support ranges', async () => {
  const server = await startServer({ size: 2 * 1024 * 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({
      url: `${server.base}/norange.bin`,
      destDir: dir,
      connections: 8
    })
    const outcome = await download.run()
    assert.equal(outcome.paused, false)
    assert.equal(await sha256File(outcome.filePath), server.hash, 'bytes must match the source exactly')
    assert.equal(path.basename(outcome.filePath), 'norange.bin')
    const ranged = server.log.filter((e) => e.status === 206)
    assert.equal(ranged.length, 0, 'a range-less server must not be asked for ranges')
    assert.equal(outcome.resumable, false)
  } finally {
    await server.close()
  }
})

test('splits the file into parallel connections that really overlap', async () => {
  const size = 6 * 1024 * 1024
  // 1.5 MB/s per connection: if the ranges ran one after another this
  // download would take ~4s, in parallel it takes ~1s.
  const server = await startServer({ size, bytesPerSec: 1.5 * 1024 * 1024 })
  const dir = await tmp()
  try {
    const started = Date.now()
    const download = new HttpDownload({
      url: `${server.base}/file.bin`,
      destDir: dir,
      connections: 4
    })
    const outcome = await download.run()
    const elapsed = (Date.now() - started) / 1000
    await sleep(250) // let the server record the close of the last response

    assert.equal(await sha256File(outcome.filePath), server.hash)

    // The probe asks for one byte (bytes=0-0); the real work is everything else.
    const ranged = server.log.filter((e) => e.status === 206 && e.range !== 'bytes=0-0')
    assert.equal(ranged.length, 4, `expected 4 range requests, saw ${ranged.length}`)

    const ranges = ranged.map((e) => {
      const [, start, end] = /bytes=(\d+)-(\d+)/.exec(e.range).map(Number)
      return { start, end }
    })
    const sorted = [...ranges].sort((a, b) => a.start - b.start)
    assert.equal(sorted[0].start, 0, 'first range starts at byte 0')
    assert.equal(sorted[sorted.length - 1].end, size - 1, 'last range ends at the last byte')
    for (let i = 1; i < sorted.length; i++) {
      assert.equal(sorted[i].start, sorted[i - 1].end + 1, 'ranges must tile the file with no gap or overlap')
    }

    // Real overlap: at least two requests were in flight at the same moment.
    const overlapping = ranged.some((a, i) =>
      ranged.some((b, j) => i !== j && a.startedAt < b.endedAt && b.startedAt < a.endedAt)
    )
    assert.ok(overlapping, 'range requests must overlap in time, not run one after another')
    assert.ok(server.state.maxActive >= 2, `server saw ${server.state.maxActive} concurrent connections`)
    assert.ok(elapsed < 3.2, `4 parallel connections took ${elapsed.toFixed(1)}s; serial would be ~4s`)
  } finally {
    await server.close()
  }
})

test('pausing and resuming continues from the partial file', async () => {
  const size = 8 * 1024 * 1024
  const server = await startServer({ size, bytesPerSec: 600 * 1024 })
  const dir = await tmp()
  try {
    const first = new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 4 })
    const running = first.run()
    // Let a chunk of the file arrive, then stop.
    await sleep(1500)
    first.pause()
    const pausedOutcome = await running
    assert.equal(pausedOutcome.paused, true, 'a paused download reports itself as paused')

    const partFiles = (await fs.readdir(dir)).filter((f) => f.endsWith('.nzlpart'))
    assert.equal(partFiles.length, 1, 'the partial file is kept for the resume')
    const stateFiles = (await fs.readdir(dir)).filter((f) => f.endsWith('.nzlpart.json'))
    assert.equal(stateFiles.length, 1, 'resume state is written next to the partial file')

    const state = JSON.parse(await fs.readFile(path.join(dir, stateFiles[0]), 'utf8'))
    const doneBefore = state.segments.reduce((sum, s) => sum + s.done, 0)
    assert.ok(doneBefore > 0, 'some bytes were already downloaded')

    server.reset()
    const second = new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 4 })
    const outcome = await second.run()
    const servedAfterResume = server.log.reduce((sum, e) => sum + e.bytes, 0)

    assert.equal(outcome.paused, false)
    assert.equal(await sha256File(outcome.filePath), server.hash, 'resumed file must be byte-identical')
    assert.ok(
      servedAfterResume < size * 0.95,
      `resume served ${servedAfterResume} of ${size} bytes; it restarted instead of continuing`
    )
    const leftovers = (await fs.readdir(dir)).filter((f) => f.includes('.nzlpart'))
    assert.deepEqual(leftovers, [], 'partial and state files are cleaned up after success')
  } finally {
    await server.close()
  }
})

test('resumes after the process is killed mid-download', async () => {
  const size = 12 * 1024 * 1024
  const server = await startServer({ size, bytesPerSec: 2 * 1024 * 1024 })
  const dir = await tmp()
  try {
    const child = spawn(
      process.execPath,
      [
        '--experimental-strip-types',
        '--import',
        './tests/ts-register.mjs',
        'tests/download-cli.mjs',
        `${server.base}/file.bin`,
        dir,
        '4'
      ],
      { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] }
    )

    let killed = false
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    await new Promise((resolve) => {
      child.stdout.on('data', async (chunk) => {
        const text = chunk.toString()
        const match = /PROGRESS (\d+)/.exec(text)
        if (match && Number(match[1]) > size * 0.4 && !killed) {
          killed = true
          child.kill('SIGKILL')
          resolve()
        }
      })
      child.on('exit', () => resolve())
      setTimeout(resolve, 20000)
    })
    assert.ok(killed, `the downloader was killed after it started writing (stderr: ${stderr.slice(0, 300)})`)

    const partAfterKill = (await fs.readdir(dir)).filter((f) => f.endsWith('.nzlpart'))
    assert.equal(partAfterKill.length, 1, 'a hard kill leaves the partial file behind')

    server.reset()
    const resumed = new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 4 })
    const outcome = await resumed.run()
    const servedAfterResume = server.log.reduce((sum, e) => sum + e.bytes, 0)

    assert.equal(await sha256File(outcome.filePath), server.hash, 'file after resume must be identical')
    assert.ok(
      servedAfterResume < size * 0.95,
      `after the kill the resume re-fetched ${servedAfterResume} of ${size} bytes`
    )
  } finally {
    await server.close()
  }
})

test('retries when the server drops the connection', async () => {
  const server = await startServer({ size: 3 * 1024 * 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({ url: `${server.base}/flaky.bin`, destDir: dir, connections: 1 })
    const outcome = await download.run()
    assert.equal(await sha256File(outcome.filePath), server.hash)
    assert.ok(server.log.length >= 2, 'the failed attempt was retried')
  } finally {
    await server.close()
  }
})

test('reports a refused request with the HTTP status', async () => {
  const server = await startServer({ size: 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({ url: `${server.base}/missing`, destDir: dir, connections: 4 })
    await assert.rejects(download.run(), /404/)
  } finally {
    await server.close()
  }
})

test('uses the file name the server sends', async () => {
  const server = await startServer({ size: 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({ url: `${server.base}/named`, destDir: dir, connections: 1 })
    const outcome = await download.run()
    assert.equal(path.basename(outcome.filePath), 'naïve report_ final.bin')
  } finally {
    await server.close()
  }
})

test('follows a redirect and downloads the target', async () => {
  const server = await startServer({ size: 2 * 1024 * 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({ url: `${server.base}/redirect.bin`, destDir: dir, connections: 4 })
    const outcome = await download.run()
    assert.equal(await sha256File(outcome.filePath), server.hash)
  } finally {
    await server.close()
  }
})

test('downloads a response with no declared length', async () => {
  const server = await startServer({ size: 1024 * 1024, bytesPerSec: 4 * 1024 * 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({ url: `${server.base}/chunked.bin`, destDir: dir, connections: 4 })
    const outcome = await download.run()
    assert.equal(await sha256File(outcome.filePath), server.hash)
  } finally {
    await server.close()
  }
})

test('never overwrites an existing file with the same name', async () => {
  const server = await startServer({ size: 1024 })
  const dir = await tmp()
  try {
    const first = await new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 1 }).run()
    const second = await new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 1 }).run()
    assert.notEqual(first.filePath, second.filePath)
    assert.equal(path.basename(second.filePath), 'file (1).bin')
  } finally {
    await server.close()
  }
})

test('refuses to save a web page when the URL is a video page', async () => {
  const server = await startServer({ size: 4096 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({
      url: `${server.base}/html`,
      destDir: dir,
      connections: 1,
      rejectHtml: true
    })
    await assert.rejects(download.run(), /web page, not a file/)
    assert.deepEqual(await fs.readdir(dir), [], 'nothing is written when the response is a page')
  } finally {
    await server.close()
  }
})

test('a partial file shorter than the resume state claims is refetched, not left with a hole', async () => {
  const size = 4 * 1024 * 1024
  const server = await startServer({ size })
  const dir = await tmp()
  try {
    const partPath = path.join(dir, 'file.bin.nzlpart')
    const statePath = `${partPath}.json`
    const half = size / 2
    // The part file holds the real first 8 KB, but the state claims half arrived:
    // exactly what a crash between writing bytes and saving the state leaves behind.
    const head = await fetch(`${server.base}/file.bin`, { headers: { Range: 'bytes=0-8191' } })
    await fs.writeFile(partPath, Buffer.from(await head.arrayBuffer()))
    await fs.writeFile(
      statePath,
      JSON.stringify({
        version: 1,
        url: `${server.base}/file.bin`,
        finalUrl: `${server.base}/file.bin`,
        total: size,
        etag: null,
        filename: 'file.bin',
        connections: 4,
        mode: 'segmented',
        segments: [
          { start: 0, end: half - 1, done: half },
          { start: half, end: size - 1, done: 0 }
        ],
        updated: Date.now()
      })
    )
    const download = new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 4 })
    const outcome = await download.run()
    assert.equal(await sha256File(outcome.filePath), server.hash, 'resuming from an optimistic state file must not leave a hole of zeros')
  } finally {
    await server.close()
  }
})

test('a leftover partial file from an earlier, larger attempt does not break the retry', async () => {
  const size = 2 * 1024 * 1024
  const server = await startServer({ size })
  const dir = await tmp()
  try {
    // An older attempt at a bigger file left 5 MB behind and its state was lost.
    await fs.writeFile(path.join(dir, 'file.bin.nzlpart'), Buffer.alloc(5 * 1024 * 1024))
    const download = new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 4 })
    const outcome = await download.run()
    assert.equal(await sha256File(outcome.filePath), server.hash, 'the retry must produce the file, not trailing bytes')
    assert.equal((await fs.stat(outcome.filePath)).size, size)
  } finally {
    await server.close()
  }
})

test('a partial file whose saved state no longer matches the server starts again cleanly', async () => {
  const size = 2 * 1024 * 1024
  const server = await startServer({ size })
  const dir = await tmp()
  try {
    const partPath = path.join(dir, 'file.bin.nzlpart')
    await fs.writeFile(partPath, Buffer.alloc(size + 4096))
    await fs.writeFile(
      `${partPath}.json`,
      JSON.stringify({
        version: 1,
        url: `${server.base}/file.bin`,
        finalUrl: `${server.base}/file.bin`,
        total: size + 4096,
        etag: null,
        filename: 'file.bin',
        connections: 4,
        mode: 'segmented',
        segments: [{ start: 0, end: size + 4095, done: size + 4096 }],
        updated: Date.now()
      })
    )
    const download = new HttpDownload({ url: `${server.base}/file.bin`, destDir: dir, connections: 4 })
    const outcome = await download.run()
    assert.equal(await sha256File(outcome.filePath), server.hash, 'a stale state must restart, not fail the size check')
  } finally {
    await server.close()
  }
})

test('a download into a folder that was deleted lands in a rebuilt folder', async () => {
  const size = 2 * 1024 * 1024
  const server = await startServer({ size })
  const root = await tmp()
  const target = path.join(root, 'gone')
  try {
    const first = new HttpDownload({ url: `${server.base}/file.bin`, destDir: target, connections: 4 })
    await first.run()
    await fs.rm(target, { recursive: true, force: true })
    // What pressing retry does: the same destination, built again from nothing.
    const second = new HttpDownload({ url: `${server.base}/file.bin`, destDir: target, connections: 4 })
    const again = await second.run()
    assert.equal(await sha256File(again.filePath), server.hash)
    assert.equal((await fs.readdir(target)).length, 1, 'the folder is back with one file in it')
  } finally {
    await server.close()
  }
})
