import test from 'node:test'
import assert from 'node:assert/strict'
import { makeBackup, mergeImport, parseBackup, BACKUP_KIND, BACKUP_VERSION } from '../src/main/engine/backup.ts'
import { splitBi } from '../src/shared/i18n-error.ts'

function settings(overrides = {}) {
  return {
    downloadDir: '/home/someone/Downloads',
    connections: 8,
    maxConcurrent: 2,
    ytdlpPath: null,
    ffmpegPath: null,
    cookiesFromBrowser: null,
    bridgeEnabled: true,
    bridgePort: 47821,
    bridgeToken: 'a'.repeat(48),
    autoUpdate: true,
    clipboardWatch: false,
    playlistArchive: false,
    rateLimits: { globalKiBps: 0, hostsKiBps: {} },
    transcribeAfterDownload: false,
    transcribeModel: 'base',
    transcribeLanguage: null,
    ...overrides
  }
}

function job(overrides = {}) {
  return {
    id: 'job-1',
    url: 'https://example.com/lecture.mp4',
    kind: 'file',
    status: 'completed',
    title: 'lecture.mp4',
    host: 'example.com',
    filePath: '/home/someone/Downloads/lecture.mp4',
    totalBytes: 4096,
    downloadedBytes: 4096,
    speed: 0,
    etaSeconds: null,
    connections: 8,
    formatId: null,
    formatLabel: null,
    extractAudioTo: null,
    audioBitrateKbps: null,
    scope: 'single',
    playlistTitle: null,
    playlistCount: null,
    playlistItems: null,
    subtitleLangs: null,
    subtitleAuto: false,
    subtitleFiles: [],
    fileCount: 0,
    folder: null,
    mediaFiles: ['/home/someone/Downloads/lecture.mp4'],
    referer: null,
    transcribe: false,
    transcriptFiles: [],
    transcriptWarning: null,
    error: null,
    alreadyDownloaded: false,
    note: null,
    createdAt: 1_700_000_000_000,
    startAt: null,
    finishedAt: 1_700_000_100_000,
    resumable: true,
    ...overrides
  }
}

const noFiles = () => false
const allFiles = () => true
let counter = 0
const makeId = () => `imported-${++counter}`

test('the file carries the queue and the settings, and never the bridge token', () => {
  const backup = makeBackup(settings(), [job()], '0.1.58', 1_700_000_200_000)
  assert.equal(backup.kind, BACKUP_KIND)
  assert.equal(backup.version, BACKUP_VERSION)
  assert.equal(backup.exportedAt, new Date(1_700_000_200_000).toISOString())
  assert.equal(backup.settings.bridgeToken, undefined, 'a bearer secret does not travel in a plain file')
  assert.equal(backup.settings.downloadDir, '/home/someone/Downloads')
  assert.equal(backup.jobs.length, 1)
  assert.equal(backup.jobs[0].url, 'https://example.com/lecture.mp4')
  assert.equal(backup.jobs[0].speed, undefined, 'the speed of a moment is not part of the queue')
  assert.equal(backup.jobs[0].note, undefined, 'an explanation from another machine is not carried over')
})

test('a file that is not a Nazzel backup is refused in words', () => {
  for (const text of ['not json at all', '[]', '{}', JSON.stringify({ kind: 'something-else', jobs: [] })]) {
    const parsed = parseBackup(text)
    assert.equal(parsed.ok, false, text)
    const halves = splitBi(parsed.reason)
    assert.ok(halves, 'the refusal is written in both languages')
    assert.ok(halves.ar.length > 0 && halves.en.length > 0)
  }
})

test('a backup from a newer build is refused instead of half read', () => {
  const text = JSON.stringify({ kind: BACKUP_KIND, version: BACKUP_VERSION + 1, jobs: [] })
  const parsed = parseBackup(text)
  assert.equal(parsed.ok, false)
  assert.match(splitBi(parsed.reason).en, /newer/)
})

test('a backup with no queue is refused', () => {
  const parsed = parseBackup(JSON.stringify({ kind: BACKUP_KIND, version: 1 }))
  assert.equal(parsed.ok, false)
  assert.match(splitBi(parsed.reason).en, /no queue/)
})

test('what is exported can be read back', () => {
  const backup = makeBackup(settings(), [job()], '0.1.58')
  const parsed = parseBackup(JSON.stringify(backup))
  assert.equal(parsed.ok, true)
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current: settings(),
    now: 1_700_000_300_000,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  assert.equal(merged.jobs.length, 1)
  assert.equal(merged.jobs[0].status, 'completed')
  assert.equal(merged.jobs[0].title, 'lecture.mp4')
  assert.equal(merged.jobs[0].note, null, 'the file is here, so there is nothing to explain')
})

test('a link already in the queue is not added a second time', () => {
  const backup = makeBackup(settings(), [job(), job({ url: 'https://example.com/other.pdf', status: 'error' })], '0.1.58')
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(['https://example.com/lecture.mp4']),
    current: settings(),
    now: 1_700_000_300_000,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  assert.equal(merged.jobs.length, 1, 'only the link that was not already here')
  assert.equal(merged.jobs[0].url, 'https://example.com/other.pdf')
  assert.equal(merged.skipped, 1)
})

test('the same file imported twice changes nothing the second time', () => {
  const backup = makeBackup(settings(), [job(), job({ url: 'https://example.com/b.pdf' })], '0.1.58')
  const parsed = parseBackup(JSON.stringify(backup))
  const first = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current: settings(),
    now: 1,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  const second = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(first.jobs.map((row) => row.url)),
    current: settings(),
    now: 2,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  assert.equal(first.jobs.length, 2)
  assert.equal(second.jobs.length, 0)
  assert.equal(second.skipped, 2)
})

test('a row without a usable link is counted and skipped, never imported', () => {
  const backup = makeBackup(
    settings(),
    [job({ url: '' }), job({ url: 'ftp://example.com/x' }), job({ url: 'https://example.com/ok.pdf' })],
    '0.1.58'
  )
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current: settings(),
    now: 1,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  assert.equal(merged.jobs.length, 1)
  assert.equal(merged.jobs[0].url, 'https://example.com/ok.pdf')
  assert.equal(merged.skipped, 2)
})

test('a download that was mid-flight comes back waiting, without a partial it does not have', () => {
  const backup = makeBackup(
    settings(),
    [job({ status: 'downloading', downloadedBytes: 2048, totalBytes: 4096, filePath: '/x/lecture.mp4' })],
    '0.1.58'
  )
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current: settings(),
    now: 1,
    makeId,
    dirExists: () => true,
    fileExists: noFiles
  })
  const row = merged.jobs[0]
  assert.equal(row.status, 'queued')
  assert.equal(row.downloadedBytes, 0, 'the bytes counted on the other machine are not this one')
  assert.equal(row.totalBytes, null)
  assert.equal(row.filePath, null)
  assert.deepEqual(row.mediaFiles, [])
  assert.equal(row.note, null, 'a job waiting to start needs no explanation about a file')
})

test('a finished row whose files are not here says so, and keeps the options it had', () => {
  const backup = makeBackup(
    settings(),
    [
      job({
        scope: 'playlist',
        folder: 'CS 101',
        playlistTitle: 'CS 101',
        transcribe: true,
        formatId: 'bestvideo[height<=1080]+bestaudio',
        subtitleLangs: ['ar'],
        subtitleAuto: true,
        mediaFiles: ['/other/phone/CS 101/1.mp4', '/other/phone/CS 101/2.mp4'],
        fileCount: 2
      })
    ],
    '0.1.58'
  )
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current: settings(),
    now: 1,
    makeId,
    dirExists: () => true,
    fileExists: noFiles
  })
  const row = merged.jobs[0]
  assert.equal(row.status, 'completed')
  assert.equal(row.folder, 'CS 101')
  assert.equal(row.transcribe, true)
  assert.equal(row.formatId, 'bestvideo[height<=1080]+bestaudio')
  assert.deepEqual(row.subtitleLangs, ['ar'])
  assert.equal(row.fileCount, 2)
  const halves = splitBi(row.note)
  assert.ok(halves, 'the row explains itself in both languages')
  assert.match(halves.en, /not on this machine/)
})

test('the settings come with the backup, except the two that belong to this machine', () => {
  const current = settings({ downloadDir: '/home/here/Downloads', bridgeToken: 'b'.repeat(48), connections: 4 })
  const backup = makeBackup(
    settings({ downloadDir: '/home/other/Downloads', connections: 12, maxConcurrent: 3, clipboardWatch: true }),
    [],
    '0.1.58'
  )
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current,
    now: 1,
    makeId,
    dirExists: (dir) => dir === '/home/here/Downloads',
    fileExists: allFiles
  })
  assert.equal(merged.settings.connections, 12, 'the imported settings win')
  assert.equal(merged.settings.maxConcurrent, 3)
  assert.equal(merged.settings.clipboardWatch, true)
  assert.equal(merged.settings.downloadDir, '/home/here/Downloads', 'a folder that is not here is not adopted')
  assert.equal(merged.settings.bridgeToken, current.bridgeToken, 'the token stays this machine’s')
})

test('an imported folder that does exist here is adopted', () => {
  const current = settings({ downloadDir: '/home/here/Downloads' })
  const backup = makeBackup(settings({ downloadDir: '/mnt/usb/Downloads' }), [], '0.1.58')
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current,
    now: 1,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  assert.equal(merged.settings.downloadDir, '/mnt/usb/Downloads')
})

test('a scheduled start in the future survives, one in the past does not', () => {
  const now = 1_700_000_000_000
  const backup = makeBackup(
    settings(),
    [
      job({ status: 'queued', startAt: now + 3_600_000 }),
      job({ url: 'https://example.com/past.pdf', status: 'queued', startAt: now - 3_600_000 })
    ],
    '0.1.58'
  )
  const parsed = parseBackup(JSON.stringify(backup))
  const merged = mergeImport({
    backup: parsed.backup,
    existingUrls: new Set(),
    current: settings(),
    now,
    makeId,
    dirExists: () => true,
    fileExists: allFiles
  })
  assert.equal(merged.jobs[0].startAt, now + 3_600_000)
  assert.equal(merged.jobs[1].startAt, null)
})
