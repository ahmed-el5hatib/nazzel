import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { DownloadManager } from '../src/main/engine/manager.ts'
import { splitBi } from '../src/shared/i18n-error.ts'

function settings(dir) {
  return {
    downloadDir: dir,
    connections: 2,
    maxConcurrent: 1,
    ytdlpPath: null,
    ffmpegPath: null,
    cookiesFromBrowser: null,
    bridgeEnabled: false,
    bridgePort: 47827,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

async function queueWith(dir, job) {
  await fs.writeFile(path.join(dir, 'queue.json'), JSON.stringify({ jobs: [job] }))
}

test('a download the app was closed on comes back paused, and says why', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-restore-'))
  await queueWith(dir, {
    id: 'job-1',
    url: 'http://example.com/lecture.mp4',
    kind: 'file',
    status: 'downloading',
    title: 'lecture.mp4',
    host: 'example.com',
    downloadedBytes: 512,
    totalBytes: 4096,
    createdAt: Date.now() - 60_000
  })
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.get('job-1')
    assert.equal(job.status, 'paused', 'it must not claim to still be downloading')
    const halves = splitBi(job.note)
    assert.ok(halves, 'the row explains itself in both languages')
    assert.match(halves.en, /app closed/)
    assert.match(halves.ar, /اتقفل/)
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('pressing play clears the explanation', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-restore2-'))
  await queueWith(dir, {
    id: 'job-2',
    url: 'http://example.com/lecture.mp4',
    kind: 'file',
    status: 'downloading',
    title: 'lecture.mp4',
    host: 'example.com',
    createdAt: Date.now() - 60_000
  })
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  try {
    manager.resume('job-2')
    const job = manager.get('job-2')
    assert.equal(job.note, null, 'the explanation belongs to the interruption, not to the job')
    assert.notEqual(job.status, 'paused')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a finished job read back from disk carries no explanation', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-restore3-'))
  // The file is really there, so the row has nothing to explain.
  const savedFile = path.join(dir, 'lecture.mp4')
  await fs.writeFile(savedFile, 'bytes')
  await queueWith(dir, {
    id: 'job-3',
    url: 'http://example.com/lecture.mp4',
    kind: 'file',
    status: 'completed',
    title: 'lecture.mp4',
    host: 'example.com',
    filePath: savedFile,
    createdAt: Date.now() - 60_000,
    finishedAt: Date.now() - 30_000
  })
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.get('job-3')
    assert.equal(job.status, 'completed')
    assert.equal(job.note, null)
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a queue file that cannot be read is kept aside, not overwritten', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-broken-'))
  await fs.writeFile(path.join(dir, 'queue.json'), '{"jobs": [ {"id": "job-1"')
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  const kept = (await fs.readdir(dir)).filter((name) => name.startsWith('queue.json.broken-'))
  assert.equal(kept.length, 1, 'the unreadable queue is moved aside where it can still be read')
  assert.equal(manager.list().length, 0, 'and the app still starts with an empty queue')
})

test('a job whose stored status this build does not know comes back as failed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-unknown-'))
  await queueWith(dir, {
    id: 'job-odd',
    url: 'http://example.com/file.mp4',
    kind: 'file',
    status: 'retrying-somehow',
    title: 'file.mp4',
    host: 'example.com',
    downloadedBytes: 10,
    totalBytes: 100,
    createdAt: Date.now() - 60_000
  })
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  const job = manager.get('job-odd')
  assert.ok(job, 'the job is kept, not dropped')
  assert.equal(job.status, 'error', 'an unknown state reads as a failure rather than crashing the row')
})

test('a finished row whose file is gone says so when the app opens', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-restore-missing-'))
  const gone = path.join(dir, 'deleted-lecture.mp4')
  await queueWith(dir, {
    id: 'job-gone',
    url: 'http://example.com/lecture.mp4',
    kind: 'file',
    status: 'completed',
    title: 'lecture.mp4',
    host: 'example.com',
    filePath: gone,
    mediaFiles: [gone],
    downloadedBytes: 4096,
    totalBytes: 4096,
    createdAt: Date.now() - 60_000
  })
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  const job = manager.get('job-gone')
  assert.equal(job.status, 'completed', 'the download did finish, so the row keeps its status')
  assert.ok(job.note, 'a row must not claim a file that is not there')
  const halves = splitBi(job.note)
  assert.ok(halves && halves.ar && halves.en, 'the note carries both languages')
  assert.match(halves.en, /not on this machine right now/)
  await manager.stop?.()
})

test('a finished row whose files are still there says nothing extra', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-restore-present-'))
  const here = path.join(dir, 'kept.mp4')
  await fs.writeFile(here, 'bytes')
  await queueWith(dir, {
    id: 'job-here',
    url: 'http://example.com/kept.mp4',
    kind: 'file',
    status: 'completed',
    title: 'kept.mp4',
    host: 'example.com',
    filePath: here,
    mediaFiles: [here],
    downloadedBytes: 5,
    totalBytes: 5,
    createdAt: Date.now() - 60_000
  })
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  const job = manager.get('job-here')
  assert.equal(job.status, 'completed')
  assert.equal(job.note, null, 'a row whose file is there must stay quiet')
  await manager.stop?.()
})
