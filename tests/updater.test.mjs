import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { Updater } from '../src/main/engine/updater.ts'
import { splitBi } from '../src/shared/i18n-error.ts'

/** Stands in for electron-updater: it only speaks when the test says so. */
class FakeBackend extends EventEmitter {
  constructor() {
    super()
    this.checks = 0
    this.installs = 0
    this.answer = 'hang'
  }

  checkForUpdates() {
    this.checks += 1
    return this.answer === 'hang' ? new Promise(() => {}) : Promise.resolve(null)
  }

  quitAndInstall() {
    this.installs += 1
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function build(overrides = {}) {
  const backend = new FakeBackend()
  const updater = new Updater({
    enabled: true,
    currentVersion: '1.0.0',
    canInstall: () => true,
    canCheck: () => true,
    backend,
    checkTimeoutMs: 40,
    firstCheckDelayMs: 0,
    ...overrides
  })
  return { backend, updater }
}

test('a check that never answers ends in an error, not "checking" for ever', async (t) => {
  const { backend, updater } = build()
  t.after(() => updater.stop())
  updater.start()
  await sleep(15)
  assert.equal(updater.getStatus().state, 'checking')
  await sleep(60)
  const status = updater.getStatus()
  assert.equal(status.state, 'error')
  assert.match(status.error, /وقت كفاية/, 'the reason is said in Arabic, like the rest of the window')
})

test('a late word from a check already given up on does not put it back to "checking"', async (t) => {
  const { backend, updater } = build()
  t.after(() => updater.stop())
  updater.start()
  await sleep(70)
  assert.equal(updater.getStatus().state, 'error')
  // The stalled attempt finally reaches the network a while later.
  backend.emit('checking-for-update')
  assert.equal(updater.getStatus().state, 'error', 'the window must not go back to "checking" with nothing behind it')
})

test('a late real answer still wins over the timeout', async (t) => {
  const { backend, updater } = build()
  t.after(() => updater.stop())
  updater.start()
  await sleep(70)
  assert.equal(updater.getStatus().state, 'error')
  backend.emit('update-not-available')
  const status = updater.getStatus()
  assert.equal(status.state, 'up-to-date')
  assert.equal(status.error, null, 'a real answer clears the timeout message')
  assert.ok(status.checkedAt)
})

test('a check that answers in time is reported as it is', async (t) => {
  const { backend, updater } = build()
  t.after(() => updater.stop())
  backend.answer = 'answer'
  updater.start()
  await sleep(30)
  assert.equal(backend.checks, 1)
  backend.emit('update-available', { version: '1.2.0' })
  assert.equal(updater.getStatus().state, 'available')
  assert.equal(updater.getStatus().version, '1.2.0')
})

test('an unpackaged run does not pretend to look for a version', async (t) => {
  const { backend, updater } = build({ canCheck: () => false })
  t.after(() => updater.stop())
  updater.start()
  await sleep(40)
  assert.equal(backend.checks, 0)
  assert.equal(updater.getStatus().state, 'idle')
})

test('the switch still turns it off', async (t) => {
  const { backend, updater } = build()
  t.after(() => updater.stop())
  updater.start()
  await sleep(20)
  updater.setEnabled(false)
  assert.equal(updater.getStatus().state, 'disabled')
  const before = backend.checks
  await sleep(60)
  assert.equal(backend.checks, before, 'nothing is looked for once the switch is off')
})

test('installing waits for a free queue and then asks the backend to restart', async (t) => {
  let busy = true
  const { backend, updater } = build({ canInstall: () => !busy })
  t.after(() => updater.stop())
  updater.start()
  backend.emit('update-downloaded', { version: '1.2.0' })
  const refused = updater.install()
  assert.equal(refused.ok, false)
  assert.match(refused.reason, /download running/i)
  busy = false
  assert.equal(updater.install().ok, true)
  await sleep(10)
  assert.equal(backend.installs, 1)
})

test('a check that finishes without a word says so instead of going quiet', async (t) => {
  const { backend, updater } = build()
  t.after(() => updater.stop())
  backend.answer = 'answer'
  const status = await updater.check()
  assert.equal(status.state, 'error', 'it must not claim to still be checking')
  const halves = splitBi(status.error)
  assert.ok(halves, 'the reason carries both languages')
  assert.match(halves.en, /could not confirm/)
  assert.ok(!/[\u0600-\u06FF]/.test(halves.en), 'the English half is English')
})
