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
    bridgePort: 47839,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

async function managerWith(dir, jobs) {
  await fs.writeFile(path.join(dir, 'queue.json'), JSON.stringify({ version: 1, jobs }))
  return new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
}

const finished = {
  id: 'job-done',
  url: 'http://127.0.0.1:1/lecture.mp4',
  kind: 'file',
  status: 'completed',
  title: 'lecture.mp4',
  host: '127.0.0.1',
  filePath: '/nowhere/lecture.mp4',
  totalBytes: 2048,
  downloadedBytes: 2048,
  connections: 2,
  folder: 'CS 101',
  transcribe: true,
  formatId: 'best',
  mediaFiles: ['/nowhere/lecture.mp4'],
  fileCount: 1,
  subtitleFiles: ['/nowhere/lecture.ar.srt'],
  transcriptFiles: ['/nowhere/lecture.txt'],
  createdAt: Date.now() - 120_000,
  finishedAt: Date.now() - 60_000
}

test('a finished row goes back to work with the settings it was given', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-again-'))
  const manager = await managerWith(dir, [finished])
  try {
    const job = manager.redownload('job-done')
    assert.ok(job, 'a finished row can be fetched again')
    assert.notEqual(job.status, 'completed', 'it is no longer finished')
    assert.notEqual(job.status, 'error', 'and it has not failed')
    assert.equal(job.finishedAt, null)
    assert.equal(job.downloadedBytes, 0, 'the old byte count belongs to the copy that is gone')
    assert.equal(job.totalBytes, null)
    assert.equal(job.filePath, null, 'the row must not claim a file it is about to replace')
    assert.deepEqual(job.mediaFiles, [])
    assert.equal(job.note, null, 'the "not on this machine" explanation is about the old copy')
    assert.equal(job.folder, 'CS 101', 'a course folder is part of what was asked for')
    assert.equal(job.transcribe, true)
    assert.equal(job.formatId, 'best')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a job that is still on its way is not started over', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-again2-'))
  const manager = await managerWith(dir, [
    { ...finished, id: 'job-paused', status: 'paused', filePath: null, mediaFiles: [], note: 'paused' }
  ])
  try {
    assert.equal(manager.redownload('job-paused'), undefined, 'a paused job resumes; it is not re-downloaded')
    assert.equal(manager.get('job-paused').status, 'paused')
    assert.equal(manager.redownload('no-such-job'), undefined)
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
