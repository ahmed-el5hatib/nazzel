import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canInstallNow, friendlyUpdateError, shouldShowBanner } from '../src/shared/update-rules.ts'

test('an update never installs while something is downloading', () => {
  assert.equal(canInstallNow('ready', 0).ok, true)
  const busy = canInstallNow('ready', 2)
  assert.equal(busy.ok, false)
  assert.match(busy.reason, /download running/i)
})

test('nothing installs before it is downloaded', () => {
  for (const state of ['idle', 'checking', 'available', 'downloading', 'error', 'disabled', 'up-to-date']) {
    const verdict = canInstallNow(state, 0)
    assert.equal(verdict.ok, false, `${state} must not install`)
    assert.ok(verdict.reason)
  }
})

test('a busy queue outranks a ready update', () => {
  assert.equal(canInstallNow('downloading', 1).ok, false)
  assert.equal(canInstallNow('ready', 1).ok, false)
})

test('network failures are explained in Arabic, unknown ones are passed through', () => {
  assert.match(friendlyUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED')), /النت/)
  assert.match(friendlyUpdateError(new Error('ENOTFOUND github.com')), /النت/)
  assert.match(friendlyUpdateError(new Error('Cannot find latest.yml')), /GitHub/)
  assert.match(friendlyUpdateError('not an AppImage'), /AppImage/)
  const odd = friendlyUpdateError(new Error('something entirely unexpected'))
  assert.equal(odd, 'something entirely unexpected')
  assert.ok(friendlyUpdateError(null).length > 0)
})

test('the banner shows only when there is something newer, and only once per session', () => {
  const base = { enabled: true, state: 'ready', dismissed: false, version: '0.2.0' }
  assert.equal(shouldShowBanner(base), true)
  assert.equal(shouldShowBanner({ ...base, state: 'downloading' }), true)
  assert.equal(shouldShowBanner({ ...base, state: 'available' }), true)
  // switched off in settings: never
  assert.equal(shouldShowBanner({ ...base, enabled: false }), false)
  // "later" dismisses it for this run
  assert.equal(shouldShowBanner({ ...base, dismissed: true }), false)
  // nothing newer, nothing to show
  assert.equal(shouldShowBanner({ ...base, state: 'up-to-date', version: null }), false)
  assert.equal(shouldShowBanner({ ...base, state: 'idle', version: null }), false)
  assert.equal(shouldShowBanner({ ...base, state: 'error', version: '0.2.0' }), false)
})
