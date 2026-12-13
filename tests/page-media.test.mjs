import test from 'node:test'
import assert from 'node:assert/strict'
import {
  countByKind,
  kindOfMime,
  kindOfName,
  kindOfUrl,
  pageTitleOf,
  sniffPageMedia
} from '../src/shared/page-media.ts'

const PAGE = 'https://example.com/course/lecture-3'

function urls(items) {
  return items.map((item) => item.url)
}

/* ------------------------------------------------------------ what counts */

test('a known extension is a file, a page is not', () => {
  assert.equal(kindOfName('clip.mp4'), 'video')
  assert.equal(kindOfName('notes.pdf'), 'pdf')
  assert.equal(kindOfName('page.html'), null)
  assert.equal(kindOfName('api.php'), null)
  assert.equal(kindOfName('data.json'), null)
  assert.equal(kindOfName('no-extension'), null)
})

test('the extension is read from the path, then from the query', () => {
  assert.equal(kindOfUrl('https://example.com/a/b.mkv?token=1'), 'video')
  assert.equal(kindOfUrl('https://example.com/download?file=lecture.pdf'), 'pdf')
  assert.equal(kindOfUrl('https://example.com/download?file=notes'), null)
  assert.equal(kindOfUrl('not a url'), null)
})

test('a media type counts when the link has no extension', () => {
  assert.equal(kindOfMime('video/mp4'), 'video')
  assert.equal(kindOfMime('audio/mpeg; charset=binary'), 'audio')
  assert.equal(kindOfMime('text/html'), null)
})

/* ------------------------------------------------------------- the page */

test('relative links resolve against the page and keep their query', () => {
  const html = `
    <a href="/files/lecture.pdf">Lecture slides</a>
    <a href="../audio/track.mp3?dl=1">Track</a>
    <a href="https://cdn.example.com/v/clip.mp4#t=10">Clip</a>`
  const items = sniffPageMedia(html, PAGE)
  assert.deepEqual(urls(items), [
    'https://example.com/files/lecture.pdf',
    'https://example.com/audio/track.mp3?dl=1',
    'https://cdn.example.com/v/clip.mp4'
  ])
})

test('the anchor text becomes the label', () => {
  const items = sniffPageMedia('<a href="/a/notes.pdf"><b>Week</b> 3 notes</a>', PAGE)
  assert.equal(items[0].label, 'Week 3 notes')
  assert.equal(items[0].name, 'notes.pdf')
  assert.equal(items[0].source, 'link')
})

test('page links, mail links, scripts and inline data are not downloads', () => {
  const html = `
    <a href="/about.html">About</a>
    <a href="/search?q=x">Search</a>
    <a href="mailto:hi@example.com">Mail</a>
    <a href="javascript:void(0)">Script</a>
    <a href="data:application/pdf;base64,AAAA">Inline</a>
    <a href="/files/real.pdf">Real</a>`
  const items = sniffPageMedia(html, PAGE)
  assert.deepEqual(urls(items), ['https://example.com/files/real.pdf'])
})

test('protocol-relative links are resolved to https on the page host', () => {
  const items = sniffPageMedia('<a href="//cdn.example.com/x.zip">Zip</a>', PAGE)
  assert.deepEqual(urls(items), ['https://cdn.example.com/x.zip'])
})

test('a base element moves the whole page', () => {
  const html = '<head><base href="https://mirror.example.com/root/"></head><a href="a/b.pdf">B</a>'
  assert.deepEqual(urls(sniffPageMedia(html, PAGE)), ['https://mirror.example.com/root/a/b.pdf'])
})

test('images come from src, srcset and lazy attributes, all of them', () => {
  const html = `
    <img src="/img/cover.jpg" alt="Cover">
    <img srcset="/img/small.png 1x, /img/large.png 2x" alt="Two sizes">
    <img data-src="/img/lazy.webp" alt="Lazy">
    <img src="/img/placeholder.gif" data-original="/img/real.webp" alt="Swapped">`
  const items = sniffPageMedia(html, PAGE)
  assert.deepEqual(urls(items), [
    'https://example.com/img/cover.jpg',
    'https://example.com/img/small.png',
    'https://example.com/img/large.png',
    'https://example.com/img/lazy.webp',
    'https://example.com/img/placeholder.gif',
    'https://example.com/img/real.webp'
  ])
  assert.equal(items[0].label, 'Cover')
  assert.equal(items[0].kind, 'image')
})

test('video and audio tags count, including a poster and a typed source', () => {
  const html = `
    <video src="/v/lesson.mp4" poster="/img/lesson.jpg" title="Lesson 3"></video>
    <video><source src="/v/stream" type="video/webm"><source src="/v/fallback.mp4"></video>
    <audio src="/a/voice.m4a"></audio>`
  const items = sniffPageMedia(html, PAGE)
  assert.deepEqual(urls(items), [
    'https://example.com/v/lesson.mp4',
    'https://example.com/img/lesson.jpg',
    'https://example.com/v/stream',
    'https://example.com/v/fallback.mp4',
    'https://example.com/a/voice.m4a'
  ])
  assert.equal(items[0].label, 'Lesson 3')
  assert.equal(items[2].kind, 'video')
})

test('social metadata is offered too', () => {
  const html = `
    <meta property="og:video" content="https://cdn.example.com/trailer.mp4">
    <meta property="og:image" content="/img/share.png">
    <meta name="twitter:image" content="/img/twitter.png">
    <meta name="description" content="not a file">`
  const items = sniffPageMedia(html, PAGE)
  assert.deepEqual(urls(items), [
    'https://cdn.example.com/trailer.mp4',
    'https://example.com/img/share.png',
    'https://example.com/img/twitter.png'
  ])
  assert.ok(items.every((item) => item.source === 'meta'))
})

test('an enclosure link is offered', () => {
  const html = '<link rel="enclosure" href="/ep/ep1.mp3" type="audio/mpeg" title="Episode 1">'
  const items = sniffPageMedia(html, PAGE)
  assert.equal(items.length, 1)
  assert.equal(items[0].source, 'enclosure')
  assert.equal(items[0].label, 'Episode 1')
})

test('the same file twice on a page is listed once', () => {
  const html = `
    <a href="/files/a.pdf">One</a>
    <a href="/files/a.pdf#page=2">Two</a>
    <img src="/files/a.pdf">`
  const items = sniffPageMedia(html, PAGE)
  assert.equal(items.length, 1)
  assert.equal(items[0].label, 'One')
})

test('an upper-case extension is still recognised', () => {
  const items = sniffPageMedia('<a href="/FILES/REPORT.PDF">Report</a>', PAGE)
  assert.equal(items[0].kind, 'pdf')
})

test('entities in a link are decoded before the request', () => {
  const items = sniffPageMedia('<a href="/get?name=a&amp;token=1&amp;x=clip.mp4">Clip</a>', PAGE)
  assert.deepEqual(urls(items), ['https://example.com/get?name=a&token=1&x=clip.mp4'])
})

test('a percent-encoded name arrives readable', () => {
  const items = sniffPageMedia(`<a href="/files/${encodeURIComponent('محاضرة ٣.pdf')}">Notes</a>`, PAGE)
  assert.equal(items[0].name, 'محاضرة ٣.pdf')
})

test('the limit holds', () => {
  const html = Array.from({ length: 50 }, (_, i) => `<a href="/f/${i}.pdf">F${i}</a>`).join('')
  assert.equal(sniffPageMedia(html, PAGE, { limit: 10 }).length, 10)
})

test('counts and the page title come back for the dialog', () => {
  const html = `
    <title>  Lecture   3 &amp; notes </title>
    <a href="/a.mp4">v</a><a href="/b.pdf">p</a><a href="/c.pdf">p</a>`
  const items = sniffPageMedia(html, PAGE)
  assert.deepEqual(countByKind(items), { video: 1, audio: 0, image: 0, pdf: 2, document: 0, archive: 0 })
  assert.equal(pageTitleOf(html), 'Lecture 3 & notes')
})

test('a page with nothing on it returns an empty list, not an error', () => {
  assert.deepEqual(sniffPageMedia('<html><body><p>Nothing here</p></body></html>', PAGE), [])
  assert.equal(pageTitleOf('<html></html>'), null)
})
