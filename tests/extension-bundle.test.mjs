import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { materializeExtension } from '../src/main/engine/extension-bundle.ts'

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-ext-'))

async function makeSource() {
  const dir = await tmp()
  await fs.writeFile(path.join(dir, 'manifest.json'), '{"manifest_version":3}')
  await fs.writeFile(path.join(dir, 'background.js'), '// worker')
  await fs.mkdir(path.join(dir, 'icons'))
  await fs.writeFile(path.join(dir, 'icons', '16.png'), 'png')
  return dir
}

test('the extension is copied to the target folder once', async () => {
  const sourceDir = await makeSource()
  const targetDir = path.join(await tmp(), 'extension')

  const first = materializeExtension({ sourceDir, targetDir, version: '1.0.0' })
  assert.equal(first.exists, true)
  assert.equal(first.error, null)
  assert.equal(first.path, targetDir)
  assert.equal(first.files, 3)
  assert.equal(await fs.readFile(path.join(targetDir, 'background.js'), 'utf8'), '// worker')

  const second = materializeExtension({ sourceDir, targetDir, version: '1.0.0' })
  assert.equal(second.files, 3)
  assert.equal(await fs.readFile(path.join(targetDir, '.nazzel-version'), 'utf8').then((s) => s.trim()), '1.0.0')
})

test('a new version replaces the folder, and a stale file does not survive', async () => {
  const sourceDir = await makeSource()
  const targetDir = path.join(await tmp(), 'extension')

  materializeExtension({ sourceDir, targetDir, version: '1.0.0' })
  await fs.writeFile(path.join(targetDir, 'leftover.js'), '// from the old build')

  const next = materializeExtension({ sourceDir, targetDir, version: '1.1.0' })
  assert.equal(next.files, 3)
  await assert.rejects(fs.stat(path.join(targetDir, 'leftover.js')))
})

test('a build without the extension says so instead of pretending', async () => {
  const empty = await tmp()
  const result = materializeExtension({ sourceDir: empty, targetDir: path.join(await tmp(), 'ext'), version: '1.0.0' })
  assert.equal(result.exists, false)
  assert.match(result.error, /does not carry the extension/)
})
