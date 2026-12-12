import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startBridge, tokenMatches, originAllowed } from '../src/main/engine/bridge.ts'

const TOKEN = 'test-token-0123456789abcdef'

let bridge
let port
const queued = []

before(async () => {
  bridge = await startBridge({
    port: 0,
    token: TOKEN,
    version: '0.0.0-test',
    queue: async (request) => {
      queued.push(request)
      return { id: 'job-1', title: request.title ?? 'untitled' }
    }
  })
  port = bridge.port
})

after(async () => {
  await bridge?.close()
})

const url = (path) => `http://127.0.0.1:${port}${path}`

test('a request without the token is refused', async () => {
  const response = await fetch(url('/queue'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/a.zip', kind: 'file' })
  })
  assert.equal(response.status, 401)
  assert.equal(queued.length, 0)
})

test('a wrong token is refused', async () => {
  const response = await fetch(url('/queue'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' },
    body: JSON.stringify({ url: 'https://example.com/a.zip', kind: 'file' })
  })
  assert.equal(response.status, 401)
  assert.equal(queued.length, 0)
})

test('a web page origin is refused even with the token', async () => {
  const response = await fetch(url('/queue'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
      Origin: 'https://evil.example'
    },
    body: JSON.stringify({ url: 'https://example.com/a.zip', kind: 'file' })
  })
  assert.equal(response.status, 403)
  assert.equal(queued.length, 0)
})

test('the right token queues a job', async () => {
  const response = await fetch(url('/queue'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
      Origin: 'chrome-extension://abcdefghijklmnop'
    },
    body: JSON.stringify({ url: 'https://example.com/a.zip', kind: 'file', title: 'a.zip' })
  })
  assert.equal(response.status, 202)
  const body = await response.json()
  assert.equal(body.ok, true)
  assert.equal(body.job.id, 'job-1')
  assert.deepEqual(queued.at(-1), { url: 'https://example.com/a.zip', kind: 'file', title: 'a.zip' })
})

test('a non-http url is refused', async () => {
  const response = await fetch(url('/queue'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ url: 'file:///etc/passwd', kind: 'file' })
  })
  assert.equal(response.status, 400)
})

test('ping needs the token and reports the app', async () => {
  assert.equal((await fetch(url('/ping'))).status, 401)
  const ok = await fetch(url('/ping'), { headers: { Authorization: `Bearer ${TOKEN}` } })
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).app, 'nazzel')
})

test('token comparison and origin rules', () => {
  assert.equal(tokenMatches(TOKEN, `Bearer ${TOKEN}`), true)
  assert.equal(tokenMatches(TOKEN, `bearer ${TOKEN}`), true)
  assert.equal(tokenMatches(TOKEN, `Bearer ${TOKEN}x`), false)
  assert.equal(tokenMatches(TOKEN, undefined), false)
  assert.equal(tokenMatches('', 'Bearer '), false)
  assert.equal(originAllowed(undefined), true)
  assert.equal(originAllowed('chrome-extension://abc'), true)
  assert.equal(originAllowed('https://example.com'), false)
})
