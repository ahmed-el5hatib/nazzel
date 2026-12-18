import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBulkLinks, matchesHistory, extractLink } from '../src/shared/bulk-links.ts'

test('accepts CRLF or spaces, keeps query strings, and drops fragments and repeats', () => {
  assert.deepEqual(parseBulkLinks('https://EXAMPLE.org/A.zip#ref\r\nhttps://example.org/A.zip https://x.org/b.bin?one=1'), {
    urls: ['https://example.org/A.zip', 'https://x.org/b.bin?one=1'], invalid: 0, duplicates: 1, videoPages: 0
  })
})
test('counts invalid, credential-bearing, and video links instead of enqueuing them', () => {
  assert.deepEqual(parseBulkLinks('foo ftp://a.org/a.zip https://user:pass@a.org/a.zip https://www.youtube.com/watch?v=12345'), {
    urls: [], invalid: 3, duplicates: 0, videoPages: 1
  })
})
test('search combines case-insensitive terms across filename, host, and URL', () => {
  const job = { title: 'Report.PDF', host: 'Example.org', url: 'https://example.org/archive/a' }
  assert.equal(matchesHistory(job, 'REPORT archive'), true)
  assert.equal(matchesHistory(job, ' example.org  PDF '), true)
  assert.equal(matchesHistory(job, 'pdf zip'), false)
  assert.equal(matchesHistory(job, '   '), true)
})

test('Arabic search ignores the ways the same word is written', () => {
  const job = {
    title: 'محاضرة الفقه - الدرس الأول.mp4',
    host: 'example.org',
    url: 'https://example.org/a.mp4'
  }
  assert.equal(matchesHistory(job, 'محاضره'), true, 'teh marbuta typed as heh')
  assert.equal(matchesHistory(job, 'الأول'), true, 'with the hamza')
  assert.equal(matchesHistory(job, 'الاول'), true, 'without the hamza')
  assert.equal(matchesHistory(job, 'محاضرة الفقه'), true)
  assert.equal(matchesHistory(job, 'الدرس الثاني'), false)
})

test('Arabic search ignores vowel marks, tatweel and Arabic-Indic digits', () => {
  const job = { title: 'مُحَاضَرَةُ الــدرس ٢', host: 'example.org', url: 'https://example.org/a.mp4' }
  assert.equal(matchesHistory(job, 'محاضرة'), true, 'vowel marks and tatweel are not part of the word')
  assert.equal(matchesHistory(job, 'الدرس 2'), true, 'Arabic-Indic digit matches the ASCII one')
})

test('the link inside a pasted message is found', () => {
  assert.deepEqual(extractLink('https://example.org/a.zip'), { url: 'https://example.org/a.zip', found: 1 })
  assert.deepEqual(extractLink('  https://example.org/a.zip  '), { url: 'https://example.org/a.zip', found: 1 })
  assert.deepEqual(extractLink('شوف الفيديو ده https://youtu.be/abc'), { url: 'https://youtu.be/abc', found: 1 })
  assert.deepEqual(extractLink('حمّله من هنا: (https://example.org/a.zip).'), { url: 'https://example.org/a.zip', found: 1 })
  assert.deepEqual(extractLink('https://a.org/x و https://b.org/y'), { url: null, found: 2 })
  assert.deepEqual(extractLink('مفيش لينك هنا'), { url: null, found: 0 })
})
