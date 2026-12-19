import test from 'node:test'
import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { installWhisper, whisperTrust } from '../src/main/engine/install-tools.ts'
import { readVerifiedTools, recordVerifiedTool } from '../src/main/engine/tool-integrity.ts'
import { whisperArchiveName, whisperBinaryName } from '../src/shared/transcribe.ts'
import {
  WHISPER_ARCHIVES,
  whisperArchiveDigest,
  whisperBinaryDigest
} from '../src/shared/whisper-sources.ts'

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')
const LOCAL = { httpsOnly: false, allowedHosts: ['127.0.0.1'] }

test('every archive the app can ask for has a recorded digest, and nothing else does', () => {
  const platforms = [
    ['win32', 'x64'],
    ['linux', 'x64'],
    ['linux', 'arm64']
  ]
  for (const [platform, arch] of platforms) {
    const archive = whisperArchiveName(platform, arch)
    const digest = whisperArchiveDigest(archive)
    const binary = whisperBinaryDigest(archive)
    assert.match(digest ?? '', /^[0-9a-f]{64}$/, `${archive} has no recorded archive digest`)
    assert.match(binary ?? '', /^[0-9a-f]{64}$/, `${archive} has no recorded binary digest`)
  }
  assert.equal(whisperArchiveDigest('whisper-bin-macos.zip'), null)
  assert.equal(whisperBinaryDigest('whisper-bin-macos.zip'), null)
  assert.equal(WHISPER_ARCHIVES.length, 3, 'a new platform means a new line, not a silent gap')
})

test('an archive with no recorded digest is never installed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-whisper-'))
  await assert.rejects(
    installWhisper(dir, dir, 'tiny', undefined, { base: 'https://example.invalid', digests: {} }),
    /no verified copy of .* for this platform/
  )
  assert.deepEqual(await fs.readdir(dir), [], 'nothing was written')
})

/** One route per request, same shape the installer asks for. */
async function serve(routes) {
  const server = http.createServer((req, res) => {
    const route = routes[req.url]
    if (!route) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'content-type': 'application/octet-stream' })
    if (req.method === 'HEAD') res.end()
    else res.end(route.body)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { server, base: `http://127.0.0.1:${port}` }
}

test('a whisper archive that does not match the recorded digest is refused', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-whisper-'))
  const archive = whisperArchiveName(process.platform, process.arch)
  const { server, base } = await serve({ [`/${archive}`]: { body: Buffer.from('a swapped archive') } })
  try {
    await assert.rejects(
      installWhisper(dir, dir, 'tiny', undefined, {
        base,
        digests: { [archive]: sha256('the archive that was verified') },
        policy: LOCAL
      }),
      /did not match its published checksum/
    )
    assert.ok(
      !(await fs.readdir(dir)).includes('whisper'),
      'nothing was extracted and nothing was installed'
    )
  } finally {
    server.close()
  }
})

test('a whisper build on disk is only used when it is the verified one', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-whisper-trust-'))
  const platform = process.platform
  const arch = process.arch
  const binary = path.join('whisper', whisperBinaryName(platform))

  assert.equal(await whisperTrust(dir, { platform, arch }), 'missing')

  await fs.mkdir(path.join(dir, 'whisper'), { recursive: true })
  await fs.writeFile(path.join(dir, binary), 'the pinned build')

  // Installed before the app recorded digests: the bytes are the pinned build's,
  // so it is recognised and adopted rather than refused.
  assert.equal(
    await whisperTrust(dir, { platform, arch, pinnedBinarySha256: sha256('the pinned build') }),
    'verified'
  )
  assert.equal(readVerifiedTools(dir)[binary].version.startsWith('b'), true)

  // Something replaced it afterwards.
  await fs.writeFile(path.join(dir, binary), 'some other build')
  assert.equal(await whisperTrust(dir, { platform, arch }), 'unverified')

  // And a recorded digest that no longer matches is the same answer.
  await recordVerifiedTool(dir, binary, sha256('the pinned build'), 'b5907')
  assert.equal(await whisperTrust(dir, { platform, arch }), 'unverified')
})
