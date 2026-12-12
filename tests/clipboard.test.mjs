import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyDownloadLink, ClipboardWatcher } from '../src/main/engine/clipboard-watch.ts'

test('a copied link to a real file is taken', () => {
  const link = classifyDownloadLink('https://example.com/files/report.pdf')
  assert.equal(link?.url, 'https://example.com/files/report.pdf')
  assert.equal(link?.fileName, 'report.pdf')
  assert.equal(link?.host, 'example.com')
})

test('plain text is ignored', () => {
  assert.equal(classifyDownloadLink('hello, look at this later'), null)
  assert.equal(classifyDownloadLink(''), null)
  assert.equal(classifyDownloadLink(null), null)
})

test('a sentence that contains a link is ignored, because it is not unambiguously a link', () => {
  assert.equal(classifyDownloadLink('download it here https://example.com/a.zip'), null)
  assert.equal(classifyDownloadLink('https://example.com/a.zip and then this'), null)
  assert.equal(classifyDownloadLink('https://example.com/a.zip\nhttps://example.com/b.zip'), null)
})

test('a page address is not a download link', () => {
  assert.equal(classifyDownloadLink('https://example.com/'), null)
  assert.equal(classifyDownloadLink('https://example.com/blog/post'), null)
  assert.equal(classifyDownloadLink('https://example.com/search?q=report.pdf'), null)
})

test('a video watch page is refused even though the app could fetch it', () => {
  assert.equal(classifyDownloadLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null)
})

test('only http and https count', () => {
  assert.equal(classifyDownloadLink('ftp://example.com/a.zip'), null)
  assert.equal(classifyDownloadLink('file:///home/sam/a.zip'), null)
  assert.equal(classifyDownloadLink('javascript:alert(1)//a.zip'), null)
})

test('a host without a dot is not a link to a server', () => {
  assert.equal(classifyDownloadLink('https://intranet/file.zip'), null)
  assert.ok(classifyDownloadLink('http://localhost:8000/file.zip'))
  assert.ok(classifyDownloadLink('http://127.0.0.1:8000/file.zip'))
})

test('query strings and ports keep the file name honest', () => {
  const link = classifyDownloadLink('https://cdn.example.com/a/b/setup-1.2.3.exe?token=abc&x=1')
  assert.equal(link?.fileName, 'setup-1.2.3.exe')
  assert.equal(link?.url, 'https://cdn.example.com/a/b/setup-1.2.3.exe?token=abc&x=1')
})

test('percent-encoded names are decoded for the notification', () => {
  assert.equal(classifyDownloadLink('https://example.com/%D9%85%D9%84%D9%81.pdf')?.fileName, 'ملف.pdf')
})

test('the same link is only taken once, and an unchanged clipboard is not re-read', async () => {
  let value = ''
  const taken = []
  const watcher = new ClipboardWatcher({ read: () => value, onLink: (link) => taken.push(link.url) })

  value = 'https://example.com/a.zip'
  await watcher.poll()
  await watcher.poll()
  assert.deepEqual(taken, ['https://example.com/a.zip'])

  // copied again later, still the same link: not a second job
  value = 'other text'
  await watcher.poll()
  value = 'https://example.com/a.zip'
  await watcher.poll()
  assert.deepEqual(taken, ['https://example.com/a.zip'])

  // a different link is taken
  value = 'https://example.com/b.zip'
  await watcher.poll()
  assert.deepEqual(taken, ['https://example.com/a.zip', 'https://example.com/b.zip'])
})

test('ordinary text never reaches the queue', async () => {
  let value = 'my phone number is 0100'
  const taken = []
  const watcher = new ClipboardWatcher({ read: () => value, onLink: (link) => taken.push(link.url) })
  await watcher.poll()
  value = 'https://example.com/blog'
  await watcher.poll()
  assert.deepEqual(taken, [])
})

test('a read that throws does not stop the watcher', async () => {
  let calls = 0
  const taken = []
  const watcher = new ClipboardWatcher({
    read: () => {
      calls += 1
      if (calls === 1) throw new Error('clipboard busy')
      return 'https://example.com/a.zip'
    },
    onLink: (link) => taken.push(link.url)
  })
  await watcher.poll()
  await watcher.poll()
  assert.deepEqual(taken, ['https://example.com/a.zip'])
})

test('the memory of taken links is capped and cleared when stopped', async () => {
  let value = ''
  const taken = []
  const watcher = new ClipboardWatcher({ read: () => value, onLink: (l) => taken.push(l.url), memoryLimit: 2 })
  for (const name of ['a', 'b', 'c']) {
    value = `https://example.com/${name}.zip`
    await watcher.poll()
  }
  assert.equal(taken.length, 3)
  assert.equal(watcher.hasTaken('https://example.com/a.zip'), false)
  assert.equal(watcher.hasTaken('https://example.com/c.zip'), true)
  watcher.stop()
  assert.equal(watcher.hasTaken('https://example.com/c.zip'), false)
})
