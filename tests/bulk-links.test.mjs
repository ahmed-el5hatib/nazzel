import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBulkLinks, matchesHistory } from '../src/shared/bulk-links.ts'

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
