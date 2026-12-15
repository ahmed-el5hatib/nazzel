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
    bridgePort: 47831,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('a save that cannot complete leaves the previous queue intact', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-atomic-'))
  const statePath = path.join(dir, 'queue.json')

  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  manager.add({ url: 'http://example.com/one.pdf', kind: 'file' })
  await sleep(1200)

  const first = await fs.readFile(statePath, 'utf8')
  const parsed = JSON.parse(first)
  assert.equal(parsed.jobs.length, 1, 'the first save must have written the job')

  // Make the directory unwritable, so the temporary file cannot be created and
  // the rename cannot happen. The queue on disk must still be the old one.
  await fs.chmod(dir, 0o555)
  try {
    manager.add({ url: 'http://example.com/two.pdf', kind: 'file' })
    await sleep(1200)
  } finally {
    await fs.chmod(dir, 0o755)
  }

  const after = await fs.readFile(statePath, 'utf8')
  assert.doesNotThrow(() => JSON.parse(after), 'the queue file must still parse')
  const jobs = JSON.parse(after).jobs
  assert.equal(jobs.length, 1, 'the failed save must not have half-written the queue')
  assert.equal(jobs[0].url, 'http://example.com/one.pdf')
  await manager.shutdown?.()
  manager.shutdown?.()
  await fs.rm(dir, { recursive: true, force: true })
})
