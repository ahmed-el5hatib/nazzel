import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { DownloadManager } from '../src/main/engine/manager.ts'

function settings(dir) {
  return {
    downloadDir: dir,
    connections: 2,
    maxConcurrent: 1,
    ytdlpPath: null,
    ffmpegPath: null,
    cookiesFromBrowser: null,
    bridgeEnabled: false,
    bridgePort: 47841,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

const job = (id, status, extra = {}) => ({
  id,
  url: `http://127.0.0.1:1/${id}.bin`,
  kind: 'file',
  status,
  title: `${id}.bin`,
  host: '127.0.0.1',
  filePath: null,
  totalBytes: null,
  downloadedBytes: 0,
  connections: 2,
  folder: null,
  mediaFiles: [],
  createdAt: Date.now() - 60_000,
  finishedAt: null,
  ...extra
})

async function managerWith(dir, jobs) {
  await fs.writeFile(path.join(dir, 'queue.json'), JSON.stringify({ version: 1, jobs }))
  return new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
}

test('every failed row goes back in the queue in one action, and keeps what it was given', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-retry-all-'))
  const manager = await managerWith(dir, [
    job('a', 'error', { error: 'HTTP 404', folder: 'CS 101' }),
    job('b', 'canceled'),
    job('c', 'completed', { filePath: '/nowhere/c.bin' })
  ])
  try {
    const count = manager.retryAllFailed()
    assert.equal(count, 2, 'the failed and the stopped row, not the finished one')
    const a = manager.get('a')
    assert.notEqual(a.status, 'error', 'it is no longer a failed row')
    assert.equal(a.error, null, 'the old error message is gone with the old attempt')
    assert.equal(a.folder, 'CS 101', 'the folder it was given is still its own')
    assert.equal(manager.get('c').status, 'completed', 'a finished row is not disturbed')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('with nothing failed, retrying everything does nothing at all', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-retry-none-'))
  const manager = await managerWith(dir, [job('done', 'completed', { filePath: '/nowhere/done.bin' })])
  try {
    assert.equal(manager.retryAllFailed(), 0)
    assert.equal(manager.get('done').status, 'completed')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('pause all stops the waiting rows too, so the queue does not keep starting them', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-pause-all-'))
  const manager = await managerWith(dir, [job('q1', 'queued'), job('q2', 'queued'), job('p1', 'paused')])
  try {
    const count = manager.pauseAll()
    assert.equal(count, 2, 'both waiting rows were paused; the one already paused is not counted twice')
    assert.equal(manager.get('q1').status, 'paused')
    assert.equal(manager.get('q2').status, 'paused')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('resume all puts every paused row back and leaves the rest alone', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-resume-all-'))
  const manager = await managerWith(dir, [
    job('p1', 'paused', { note: 'stopped when the app closed' }),
    job('p2', 'paused'),
    job('done', 'completed', { filePath: '/nowhere/done.bin' })
  ])
  try {
    const count = manager.resumeAll()
    assert.equal(count, 2)
    assert.equal(manager.get('p1').note, null, 'the explanation belonged to the interruption')
    assert.equal(manager.get('done').status, 'completed')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
