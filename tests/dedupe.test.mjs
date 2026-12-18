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
    bridgePort: 47833,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false
  }
}

test('a link already waiting in the queue is recognised, and a cancelled one is not', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-dedupe-'))
  const manager = new DownloadManager(settings(dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  try {
    const later = Date.now() + 3600_000
    const waiting = manager.add({ url: 'http://example.com/big.iso', kind: 'file', startAt: later })
    assert.equal(manager.get(waiting.id).status, 'queued')
    assert.equal(manager.activeWithUrl('http://example.com/big.iso')?.id, waiting.id, 'a waiting job counts as active')

    manager.cancel(waiting.id)
    assert.equal(manager.activeWithUrl('http://example.com/big.iso'), undefined, 'a cancelled job does not block a new one')
  } finally {
    await manager.stop?.()
  }
})
