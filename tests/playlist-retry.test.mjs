import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { DownloadManager } from '../src/main/engine/manager.ts'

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
    bridgePort: 47831,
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
  for (let i = 0; i < 80; i++) {
    const job = manager.get(id)
    if (job && ['completed', 'error', 'canceled'].includes(job.status)) return job
    await sleep(100)
  }
  return manager.get(id)
}

test('a playlist retry keeps the videos an earlier attempt already saved', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-playlist-retry-'))
  const folder = path.join(dir, 'My Play')
  await fs.mkdir(folder, { recursive: true })
  const one = path.join(folder, 'video 1 [a1].mp4')
  const two = path.join(folder, 'video 2 [a2].mp4')
  const three = path.join(folder, 'video 3 [a3].mp4')

  // The first attempt saves one video of three and then breaks.
  const tool = await fakeTool(
    dir,
    `printf 'x' > "${one}"
echo "NAZZEL_FILE:${one}"
echo "ERROR: unable to download video data" >&2
exit 1`
  )
  const manager = new DownloadManager(settings(dir), { ytdlp: tool, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.add({
      url: 'https://example.com/playlist',
      kind: 'video',
      scope: 'playlist',
      playlistTitle: 'My Play',
      playlistCount: 3
    })
    const failed = await settle(manager, job.id)
    assert.equal(failed.status, 'error', 'the first attempt must fail for the retry to mean anything')
    assert.equal(failed.fileCount, 0)

    // The retry picks up the two that are missing and leaves the saved one alone.
    await fakeTool(
      dir,
      `printf 'x' > "${two}"
printf 'x' > "${three}"
echo "NAZZEL_FILE:${two}"
echo "NAZZEL_FILE:${three}"`
    )
    manager.resume(job.id)
    const done = await settle(manager, job.id)
    assert.equal(done.status, 'completed')
    assert.equal(done.fileCount, 3, 'the row must count all three videos, not only the two it just fetched')
    assert.equal(done.mediaFiles.length, 3)
    assert.equal(done.alreadyDownloaded, false, 'the retry did download something')
    assert.equal((await fs.readdir(folder)).length, 3, 'no video is downloaded twice')
  } finally {
    await manager.stop?.()
  }
})

test('a playlist retry recreates its folder when the folder was deleted', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-playlist-gone-'))
  const folder = path.join(dir, 'Gone Play')
  await fs.mkdir(folder, { recursive: true })
  const one = path.join(folder, 'a [1].mp4')
  const two = path.join(folder, 'b [2].mp4')

  const tool = await fakeTool(
    dir,
    `printf 'x' > "${one}"
echo "NAZZEL_FILE:${one}"
exit 1`
  )
  const manager = new DownloadManager(settings(dir), { ytdlp: tool, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.add({
      url: 'https://example.com/playlist',
      kind: 'video',
      scope: 'playlist',
      playlistTitle: 'Gone Play',
      playlistCount: 2
    })
    const failed = await settle(manager, job.id)
    assert.equal(failed.status, 'error')

    // The folder is gone between attempts: the retry must build it again.
    await fs.rm(folder, { recursive: true, force: true })
    await fakeTool(
      dir,
      `printf 'x' > "${one}"
printf 'x' > "${two}"
echo "NAZZEL_FILE:${one}"
echo "NAZZEL_FILE:${two}"`
    )
    manager.resume(job.id)
    const done = await settle(manager, job.id)
    assert.equal(done.status, 'completed', 'a deleted folder must not stop the retry')
    assert.equal(done.fileCount, 2)
    assert.equal((await fs.readdir(folder)).length, 2, 'the folder is back with both videos')
  } finally {
    await manager.stop?.()
  }
})
