import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { DownloadManager } from '../src/main/engine/manager.ts'
import { startServer } from './test-server.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function settings(dir) {
  return {
    downloadDir: dir,
    connections: 2,
    maxConcurrent: 1,
    ytdlpPath: null,
    ffmpegPath: null,
    cookiesFromBrowser: null,
    bridgeEnabled: false,
    bridgePort: 47821,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

test('a job with a start time in the future waits, then runs by itself', async () => {
  const server = await startServer({ size: 64 * 1024 })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-sched-'))
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null }, dir)
  try {
    const when = Date.now() + 2000
    const job = manager.add({ url: server.base + '/file.bin', kind: 'file', startAt: when })
    assert.equal(job.startAt, when)
    assert.equal(manager.get(job.id)?.status, 'queued')
    await sleep(700)
    assert.equal(manager.get(job.id)?.status, 'queued')
    assert.equal(manager.get(job.id)?.downloadedBytes, 0)
    await sleep(4000)
    const after = manager.get(job.id)
    assert.ok(after, 'the job is still in the queue')
    assert.notEqual(after.status, 'queued', 'expected it to start on its own, status is ' + after.status)
  } finally {
    manager.shutdown()
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a start time in the past just starts the job now', async () => {
  const server = await startServer({ size: 32 * 1024 })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-sched2-'))
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null }, dir)
  try {
    const job = manager.add({ url: server.base + '/file.bin', kind: 'file', startAt: Date.now() - 60000 })
    assert.equal(job.startAt, null)
    await sleep(1500)
    assert.notEqual(manager.get(job.id)?.status, 'queued')
  } finally {
    manager.shutdown()
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a scheduled job can be released to start now', async () => {
  const server = await startServer({ size: 32 * 1024 })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-sched3-'))
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null }, dir)
  try {
    const job = manager.add({ url: server.base + '/file.bin', kind: 'file', startAt: Date.now() + 60000 })
    assert.equal(manager.get(job.id)?.status, 'queued')
    const moved = manager.setStartAt(job.id, null)
    assert.equal(moved?.startAt, null)
    await sleep(1500)
    assert.notEqual(manager.get(job.id)?.status, 'queued')
  } finally {
    manager.shutdown()
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a job that does not say either way follows the transcription switch', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-sched3-'))
  const manager = new DownloadManager(
    { ...settings(dir), transcribeAfterDownload: true },
    { ytdlp: null, ffmpeg: null, whisper: null },
    dir
  )
  try {
    // A future start time keeps both jobs in the queue: this is about the
    // decision made when a job is created, not about downloading anything.
    const later = Date.now() + 60_000
    const follows = manager.add({ url: 'https://example.com/a.mp3', kind: 'file', startAt: later })
    assert.equal(follows.transcribe, true, 'the switch covers a job that did not say otherwise')
    const refused = manager.add({ url: 'https://example.com/b.mp3', kind: 'file', transcribe: false, startAt: later })
    assert.equal(refused.transcribe, false, 'an explicit no wins over the switch')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('removing a job cleans its partial files out of its folder too', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-sched4-'))
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.add({
      url: 'https://example.com/lecture.mp4',
      kind: 'file',
      folder: 'Course',
      startAt: Date.now() + 60_000
    })
    const folder = path.join(dir, 'Course')
    await fs.mkdir(folder, { recursive: true })
    const partial = path.join(folder, 'lecture.mp4.nzlpart')
    await fs.writeFile(partial, 'half a file')
    manager.remove(job.id)
    await sleep(300)
    await fs.stat(partial).then(
      () => assert.fail('the partial file inside the course folder was left behind'),
      () => {}
    )
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
