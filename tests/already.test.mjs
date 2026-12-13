import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { DownloadManager } from '../src/main/engine/manager.ts'
import { saysAlreadyDownloaded } from '../src/main/engine/ytdlp.ts'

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
    bridgePort: 47825,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

/** A stand-in for yt-dlp: it prints what a run would have printed. */
async function fakeTool(dir, body) {
  const file = path.join(dir, 'fake-ytdlp.sh')
  await fs.writeFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  return { command: file, args: [] }
}

async function settle(manager, id) {
  for (let i = 0; i < 60; i++) {
    const job = manager.get(id)
    if (job && ['completed', 'error', 'canceled'].includes(job.status)) return job
    await sleep(100)
  }
  return manager.get(id)
}

test('the library saying "already downloaded" is understood', () => {
  assert.equal(saysAlreadyDownloaded('[download] /tmp/x.mp4 has already been downloaded'), true)
  assert.equal(saysAlreadyDownloaded('[download] 100% of 1.00MiB'), false)
})

test('a job whose file was already in the folder does not claim a download', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-already-'))
  const existing = path.join(dir, 'lecture [abc].mp3')
  await fs.writeFile(existing, 'older copy')
  const old = new Date(Date.now() - 60_000)
  await fs.utimes(existing, old, old)
  const tool = await fakeTool(dir, `echo "NAZZEL_FILE:${existing}"`)
  const manager = new DownloadManager(settings(dir), { ytdlp: tool, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.add({ url: 'https://example.com/v', kind: 'video', scope: 'single' })
    const settled = await settle(manager, job.id)
    assert.equal(settled.status, 'completed')
    assert.equal(settled.alreadyDownloaded, true, 'nothing was written, and the row must say so')
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('a job that really wrote a new file is a download', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-fresh-'))
  const fresh = path.join(dir, 'lecture [xyz].mp3')
  const tool = await fakeTool(dir, `printf 'fresh copy' > "${fresh}"\necho "NAZZEL_FILE:${fresh}"`)
  const manager = new DownloadManager(settings(dir), { ytdlp: tool, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.add({ url: 'https://example.com/v', kind: 'video', scope: 'single' })
    const settled = await settle(manager, job.id)
    assert.equal(settled.status, 'completed')
    assert.equal(settled.alreadyDownloaded, false)
  } finally {
    manager.shutdown()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
