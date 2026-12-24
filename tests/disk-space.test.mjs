import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { DISK_RESERVE_BYTES, roomFor } from '../src/shared/disk-space.ts'
import { HttpDownload } from '../src/main/engine/http-download.ts'
import { startServer } from './test-server.mjs'
import { splitBi } from '../src/shared/i18n-error.ts'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-room-'))

test('a size nobody knows is not a reason to refuse', () => {
  assert.equal(roomFor(10, null).ok, true)
  assert.equal(roomFor(null, 10).ok, true)
  assert.equal(roomFor(undefined, undefined).ok, true)
  assert.equal(roomFor(Number.NaN, 10).ok, true)
})

test('the reserve is kept free, not spent', () => {
  const needed = 1024 * 1024 * 1024
  assert.equal(roomFor(needed + DISK_RESERVE_BYTES, needed).ok, true, 'exactly the size plus the reserve fits')
  assert.equal(roomFor(needed + DISK_RESERVE_BYTES - 1, needed).ok, false, 'one byte short of the reserve does not')
  assert.equal(roomFor(needed, needed, 0).ok, true, 'with no reserve the exact size is enough')
})

test('a file that is already fully here needs no room', () => {
  assert.equal(roomFor(0, 0).ok, true)
  assert.equal(roomFor(0, -5).ok, true)
})

test('a download that cannot fit is refused before anything is written', async () => {
  const server = await startServer({ size: 1024 * 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({
      url: `${server.base}/file.bin`,
      destDir: dir,
      connections: 2,
      // The device says it has 2 MB free and the file is 1 MB plus a 64 MB
      // reserve, so there is no room for it.
      freeSpace: async () => 2 * 1024 * 1024
    })
    await assert.rejects(download.run(), (err) => {
      const halves = splitBi(err.message)
      assert.ok(halves, 'the refusal is written in both languages')
      assert.match(halves.en, /not enough room/i)
      assert.match(halves.en, /free/)
      assert.match(halves.ar, /المساحة/)
      return true
    })
    const left = await fs.readdir(dir)
    assert.deepEqual(left, [], 'no partial file may be left behind')
    assert.equal(server.log.filter((e) => e.status === 206 && e.range !== 'bytes=0-0').length, 0, 'nothing was fetched')
  } finally {
    await server.close()
  }
})

test('a device that will not report its free space does not stop a download', async () => {
  const server = await startServer({ size: 512 * 1024 })
  const dir = await tmp()
  try {
    const download = new HttpDownload({
      url: `${server.base}/file.bin`,
      destDir: dir,
      connections: 1,
      freeSpace: async () => null
    })
    const outcome = await download.run()
    assert.equal(outcome.paused, false)
    assert.equal(path.basename(outcome.filePath), 'file.bin')
  } finally {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})
