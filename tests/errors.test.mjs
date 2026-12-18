import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { friendlyFileError } from '../src/main/engine/util.ts'
import { friendlyUpdateError } from '../src/shared/update-rules.ts'
import { friendlyVideoError } from '../src/main/engine/ytdlp.ts'
import { splitBi } from '../src/shared/i18n-error.ts'
import { DownloadManager } from '../src/main/engine/manager.ts'
import { startServer } from './test-server.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function settings(downloadDir, dir) {
  return {
    downloadDir,
    connections: 2,
    maxConcurrent: 1,
    ytdlpPath: null,
    ffmpegPath: null,
    cookiesFromBrowser: null,
    bridgeEnabled: false,
    bridgePort: 47821,
    bridgeToken: 'x'.repeat(32),
    autoUpdate: false,
    clipboardWatch: false,
    portableDataDir: dir
  }
}

test('a folder that is gone says to pick another one', () => {
  const raw = "ENOENT: no such file or directory, open '/home/ahmed/Downloads/x.mp4'"
  const message = friendlyFileError(raw)
  assert.match(message, /مش موجود/)
  assert.match(message, /الإعدادات/)
  assert.match(message, /جرّب تاني/, 'a retry rebuilds the folder, so it must be offered')
  assert.ok(!/ENOENT/.test(message), 'the raw code must not reach the window')
})

test('a folder that is really a file is the same problem', () => {
  assert.match(friendlyFileError('ENOTDIR: not a directory, mkdir \'/tmp/x/y\''), /مش موجود/)
})

test('a protected folder says the app is not allowed to write there', () => {
  const message = friendlyFileError("EACCES: permission denied, open 'C:\\Program Files\\x.mp4'")
  assert.match(message, /مش مسموح/)
})

test('a full disk says there is no room', () => {
  assert.match(friendlyFileError('ENOSPC: no space left on device, write'), /مساحة/)
})

test('a name the file system refuses says the name is the problem', () => {
  assert.match(friendlyFileError('ENAMETOOLONG: name too long, open'), /اسم الملف طويل/)
})

test('a file held open by another program says so', () => {
  assert.match(friendlyFileError('EBUSY: resource busy or locked, open'), /مفتوح في برنامج تاني/)
})

test('a read-only place says to pick another folder', () => {
  assert.match(friendlyFileError('EROFS: read-only file system, open'), /للقراءة بس/)
})

test('an error that is not about files is left as it was', () => {
  assert.equal(friendlyFileError('The server answered 404'), 'The server answered 404')
})

test('a job whose folder cannot be made ends with a message the user can act on', async () => {
  const server = await startServer({ size: 1024 })
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-err-'))
  const blocker = path.join(dir, 'blocker')
  await fs.writeFile(blocker, 'not a folder')
  const manager = new DownloadManager(settings(path.join(blocker, 'inside'), dir), { ytdlp: null, ffmpeg: null, whisper: null }, dir)
  try {
    const job = manager.add({ url: `${server.base}/file.bin`, kind: 'file' })
    for (let i = 0; i < 40 && !['error', 'completed', 'canceled'].includes(manager.get(job.id)?.status); i++) {
      await sleep(150)
    }
    const settled = manager.get(job.id)
    assert.equal(settled.status, 'error')
    assert.match(settled.error, /مش موجود/, 'the row must say what to do, not print a raw code')
  } finally {
    manager.shutdown()
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('every failure message the window can show carries both languages', () => {
  const messages = [
    friendlyFileError('ENOENT: no such file or directory, open'),
    friendlyFileError('ENOTDIR: not a directory, mkdir'),
    friendlyFileError('EACCES: permission denied, open'),
    friendlyFileError('EPERM: operation not permitted, open'),
    friendlyFileError('ENOSPC: no space left on device, write'),
    friendlyFileError('ENAMETOOLONG: name too long, open'),
    friendlyFileError('EBUSY: resource busy or locked, open'),
    friendlyFileError('EROFS: read-only file system, open'),
    friendlyUpdateError('The update check timed out'),
    friendlyUpdateError('net::ERR_INTERNET_DISCONNECTED'),
    friendlyUpdateError('404 Not Found latest.yml'),
    friendlyUpdateError('APPIMAGE env is not defined'),
    friendlyUpdateError(''),
    friendlyVideoError('ERROR: Sign in to confirm you are not a bot'),
    friendlyVideoError('ERROR: This video is unavailable'),
    friendlyVideoError('ERROR: ffmpeg not found')
  ]
  for (const message of messages) {
    const halves = splitBi(message)
    assert.ok(halves, `no English half in: ${message}`)
    assert.ok(halves.ar.length > 0 && halves.en.length > 0, `an empty half in: ${message}`)
    assert.ok(!/[\u0600-\u06FF]/.test(halves.en), `Arabic left in the English half: ${halves.en}`)
  }
})

test('a message that is not one of ours is passed through untouched', () => {
  assert.equal(friendlyFileError('The server answered 404'), 'The server answered 404')
  assert.equal(splitBi(friendlyFileError('The server answered 404')), null)
})

test('the retry log lines read in Arabic, not English', async () => {
  const { arForLog } = await import('../src/shared/i18n-error.ts')
  for (const line of [
    'the file changed on the server since the last attempt; starting again from the beginning',
    'the file on the server is a different size now; starting again from the beginning',
    'the partial file was shorter than the resume state claimed; fetching the missing part again'
  ]) {
    const arabic = arForLog(line)
    assert.ok(arabic, `no Arabic for: ${line}`)
    assert.match(arabic, /[\u0600-\u06FF]/, 'the Arabic half must be Arabic')
  }
})

test('a failed secure connection says what went wrong, not OpenSSL', () => {
  const raw = 'write EPROTO 140234:error:100000f7:SSL routines:OPENSSL_internal:WRONG_VERSION_NUMBER'
  const message = friendlyFileError(raw)
  assert.match(message, /المشفّر|https/)
  assert.ok(!/OPENSSL|EPROTO/.test(message), 'raw OpenSSL text must not reach the row')
})

test('a host that does not exist and a server that drops the connection read as sentences', () => {
  assert.match(friendlyFileError('getaddrinfo ENOTFOUND no-such-host.example'), /مش لاقي السيرفر/)
  assert.match(friendlyFileError('connect ECONNREFUSED 127.0.0.1:80'), /رفض الاتصال/)
  assert.match(friendlyFileError('socket hang up'), /رفض الاتصال/)
  assert.match(friendlyFileError('ETIMEDOUT'), /وقت كفاية/)
})
