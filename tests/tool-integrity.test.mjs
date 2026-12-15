import test from 'node:test'
import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import { downloadFile, installYtDlpNewest } from '../src/main/engine/install-tools.ts'
import { isVerifiedTool, readVerifiedTools, recordVerifiedTool, toolTrust } from '../src/main/engine/tool-integrity.ts'
import {
  FFMPEG_BTBN_ASSET,
  FFMPEG_BTBN_BUILD,
  FFMPEG_GYAN_PACKAGE,
  TOOL_DOWNLOAD_POLICY,
  YTDLP_CHECKSUMS_URL,
  YTDLP_RELEASE_BASE,
  YTDLP_VERSION,
  assertDownloadUrl,
  checksumEntry,
  ytdlpAssetName,
  ytdlpTagFromLocation,
  checksumFor,
  hostAllowed,
  singleChecksum
} from '../src/shared/tool-sources.ts'

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')

const SUMS = [
  '72dc239eb5d7706361f166198753981d5353ef2d44672d0a5034a57ce595b26d  yt-dlp',
  'ac8abef21e2c2a6a341cff7969b05497aad40390b22beb5ab1bd1cdcf8792df5  yt-dlp.exe',
  'not-a-digest  yt-dlp_macos'
].join('\n')

test('a checksum list gives the digest for one file and nothing else', () => {
  assert.equal(
    checksumFor(SUMS, 'yt-dlp.exe'),
    'ac8abef21e2c2a6a341cff7969b05497aad40390b22beb5ab1bd1cdcf8792df5'
  )
  assert.equal(
    checksumFor(SUMS, 'yt-dlp'),
    '72dc239eb5d7706361f166198753981d5353ef2d44672d0a5034a57ce595b26d'
  )
  // A line whose digest is not a digest is skipped, not returned.
  assert.equal(checksumFor(SUMS, 'yt-dlp_macos'), null)
  assert.equal(checksumFor(SUMS, 'ffmpeg.exe'), null)
})

test('a checksum list written the other way round still parses', () => {
  const text = [
    'a8c0ed09ca66c3c68203e548974f7d4b2a12f8ffdebf8439487d397dc6aa64f7 *ffmpeg-N-1-win64-gpl.zip',
    '082e6101867a636b2d83cf2dcd33916dd2f735195d9ffe10e18fee24b3b7bcf2  ./build/ffmpeg.exe'
  ].join('\r\n')
  assert.equal(
    checksumFor(text, 'ffmpeg-N-1-win64-gpl.zip'),
    'a8c0ed09ca66c3c68203e548974f7d4b2a12f8ffdebf8439487d397dc6aa64f7'
  )
  assert.equal(
    checksumFor(text, 'ffmpeg.exe'),
    '082e6101867a636b2d83cf2dcd33916dd2f735195d9ffe10e18fee24b3b7bcf2'
  )
})

test('a publisher that puts the build number in the file name still resolves', () => {
  // BtbN names its archives with the build in front, so the name in the list is
  // the name the download URL has to use.
  const text = [
    'ee0d8ea9fb1ba7058a5d8d775c717034d998243976d83a52868511719df5b917  ffmpeg-N-129876-gaf226e2171-win64-gpl-shared.zip',
    'a8c0ed09ca66c3c68203e548974f7d4b2a12f8ffdebf8439487d397dc6aa64f7  ffmpeg-N-129876-gaf226e2171-win64-gpl.zip'
  ].join('\n')
  assert.deepEqual(checksumEntry(text, 'win64-gpl.zip'), {
    name: 'ffmpeg-N-129876-gaf226e2171-win64-gpl.zip',
    sha256: 'a8c0ed09ca66c3c68203e548974f7d4b2a12f8ffdebf8439487d397dc6aa64f7'
  })
  assert.equal(checksumEntry(text, 'linux64-gpl.tar.xz'), null)
})

test('a bare sidecar digest is read, and junk is not', () => {
  const digest = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
  assert.equal(singleChecksum(`${digest}\n`), digest)
  assert.equal(singleChecksum('<!doctype html><html>not a checksum</html>'), null)
  assert.equal(singleChecksum(''), null)
})

test('every pinned tool address is https on a host the app trusts', () => {
  assert.ok(YTDLP_RELEASE_BASE.startsWith('https://'))
  assert.ok(YTDLP_CHECKSUMS_URL.startsWith('https://'))
  assert.equal(assertDownloadUrl(YTDLP_RELEASE_BASE, TOOL_DOWNLOAD_POLICY), undefined)
  assert.equal(assertDownloadUrl(YTDLP_CHECKSUMS_URL, TOOL_DOWNLOAD_POLICY), undefined)
  // The GitHub release host hands the asset to its storage host, which is why
  // that one has to be on the list too.
  assert.equal(
    assertDownloadUrl('https://release-assets.githubusercontent.com/x/yt-dlp.exe', TOOL_DOWNLOAD_POLICY),
    undefined
  )
})

test('a download address that leaves https or the trusted hosts is refused', () => {
  assert.throws(
    () => assertDownloadUrl('http://github.com/yt-dlp/yt-dlp/releases/download/x/yt-dlp.exe', TOOL_DOWNLOAD_POLICY),
    /unencrypted/
  )
  assert.throws(
    () => assertDownloadUrl('https://attacker.example/yt-dlp.exe', TOOL_DOWNLOAD_POLICY),
    /only installs tools from its own sources/
  )
  // A look-alike host is not a subdomain of a trusted one.
  assert.throws(() => assertDownloadUrl('https://gyan.dev.attacker.example/x.zip', TOOL_DOWNLOAD_POLICY), /Refused/)
  assert.equal(hostAllowed('www.gyan.dev', TOOL_DOWNLOAD_POLICY.allowedHosts), true)
  assert.equal(hostAllowed('gyan.dev', TOOL_DOWNLOAD_POLICY.allowedHosts), true)
})

/** A server that answers one path with `body`, and can redirect to `to`. */
async function serve(routes) {
  const server = http.createServer((req, res) => {
    const route = routes[req.url]
    if (!route) {
      res.writeHead(404).end()
      return
    }
    if (route.redirect) {
      res.writeHead(302, { location: route.redirect }).end()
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

const LOCAL = { httpsOnly: false, allowedHosts: ['127.0.0.1'] }

test('a download that matches its digest is put in place, and no .part is left', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-dl-'))
  const { server, base } = await serve({ '/tool.exe': { body: Buffer.from('a real binary') } })
  try {
    const target = path.join(dir, 'tool.exe')
    await downloadFile(`${base}/tool.exe`, target, {
      expectedSha256: sha256('a real binary'),
      policy: LOCAL
    })
    assert.equal(await fs.readFile(target, 'utf8'), 'a real binary')
    const left = await fs.readdir(dir)
    assert.deepEqual(left, ['tool.exe'], 'nothing but the verified file is left behind')
  } finally {
    server.close()
  }
})

test('a download that does not match its digest is deleted, not installed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-dl-'))
  const { server, base } = await serve({ '/tool.exe': { body: Buffer.from('a swapped binary') } })
  try {
    const target = path.join(dir, 'tool.exe')
    await assert.rejects(
      downloadFile(`${base}/tool.exe`, target, {
        expectedSha256: sha256('the expected binary'),
        policy: LOCAL
      }),
      /did not match its published checksum/
    )
    assert.deepEqual(await fs.readdir(dir), [], 'the partial file is gone and nothing took its name')
  } finally {
    server.close()
  }
})

test('a redirect to a host nobody approved is refused mid-chain', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-dl-'))
  // localhost and 127.0.0.1 are the same machine, different names: the policy
  // allows only the second one, so the redirect has to stop here.
  const { server, base } = await serve({ '/tool.exe': { redirect: 'http://localhost:1/tool.exe' } })
  try {
    await assert.rejects(
      downloadFile(`${base}/tool.exe`, path.join(dir, 'tool.exe'), {
        expectedSha256: sha256('anything'),
        policy: LOCAL
      }),
      /Refused a download from localhost/
    )
    assert.deepEqual(await fs.readdir(dir), [])
  } finally {
    server.close()
  }
})

test('an https-only policy refuses the very first http hop', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-dl-'))
  const { server, base } = await serve({ '/tool.exe': { body: Buffer.from('x') } })
  try {
    await assert.rejects(
      downloadFile(`${base}/tool.exe`, path.join(dir, 'tool.exe'), {
        expectedSha256: sha256('x'),
        policy: { httpsOnly: true, allowedHosts: ['127.0.0.1'] }
      }),
      /unencrypted/
    )
  } finally {
    server.close()
  }
})

test('a tool file is only trusted while it still matches the digest that was verified', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-tools-'))
  const file = path.join(dir, 'yt-dlp.exe')
  await fs.writeFile(file, 'the verified build')
  assert.equal(await toolTrust(dir, 'yt-dlp.exe'), 'unverified', 'no manifest line means no trust')

  await recordVerifiedTool(dir, 'yt-dlp.exe', sha256('the verified build'), YTDLP_VERSION)
  assert.equal(await toolTrust(dir, 'yt-dlp.exe'), 'verified')
  assert.equal(await isVerifiedTool(dir, 'yt-dlp.exe'), true)

  // Something replaced the file after it was verified: it must stop being run.
  await fs.writeFile(file, 'a swapped build')
  await fs.utimes(file, new Date(), new Date())
  assert.equal(await toolTrust(dir, 'yt-dlp.exe'), 'unverified')
  assert.equal(await isVerifiedTool(dir, 'yt-dlp.exe'), false)

  assert.equal(await toolTrust(dir, 'ffmpeg.exe'), 'missing')
})

test('the newest-release redirect is read for its tag, and nothing else', () => {
  assert.equal(
    ytdlpTagFromLocation('https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12'),
    '2026.12.12'
  )
  assert.equal(
    ytdlpTagFromLocation(['https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.15.213000']),
    '2026.12.15.213000'
  )
  // Anything that is not a dated release tag is refused rather than used as a URL part.
  assert.equal(ytdlpTagFromLocation('https://github.com/yt-dlp/yt-dlp/releases/latest'), null)
  assert.equal(ytdlpTagFromLocation('https://github.com/yt-dlp/yt-dlp/releases/tag/nightly'), null)
  assert.equal(ytdlpTagFromLocation('https://github.com/yt-dlp/yt-dlp/releases/tag/../../etc'), null)
  assert.equal(ytdlpTagFromLocation(undefined), null)
})

/** A stand-in for GitHub's release host, serving one release tag end to end. */
async function releaseServer(tag, assetBody, checksumOverride) {
  const asset = ytdlpAssetName(process.platform)
  const digest = checksumOverride ?? sha256(assetBody)
  const served = await serve({
    '/releases/latest': { redirect: `/releases/tag/${tag}` },
    [`/releases/download/${tag}/SHA2-256SUMS`]: {
      body: Buffer.from(`${digest}  ${asset}\n`)
    },
    [`/releases/download/${tag}/${asset}`]: { body: Buffer.from(assetBody) }
  })
  return {
    ...served,
    source: {
      latestUrl: `${served.base}/releases/latest`,
      releaseRoot: `${served.base}/releases/download`,
      policy: LOCAL
    }
  }
}

test('the newest release installs when it matches its own checksum list', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-newest-'))
  const { server, source } = await releaseServer('2026.12.15', 'the newest build')
  try {
    const result = await installYtDlpNewest(dir, undefined, source)
    assert.equal(result.version, '2026.12.15')
    assert.equal(await fs.readFile(result.path, 'utf8'), 'the newest build')
    assert.equal(readVerifiedTools(dir)[ytdlpAssetName(process.platform)].version, '2026.12.15')
    assert.equal(await toolTrust(dir, ytdlpAssetName(process.platform)), 'verified')
  } finally {
    server.close()
  }
})

test('a newest release that does not match leaves the working copy exactly as it was', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nazzel-newest-'))
  const asset = ytdlpAssetName(process.platform)
  const before = 'the pinned build, still working'
  await fs.writeFile(path.join(dir, asset), before)
  await recordVerifiedTool(dir, asset, sha256(before), YTDLP_VERSION)

  // The release answers with bytes that are not what its checksum list claims.
  const { server, source } = await releaseServer('2026.12.15', 'a swapped build', sha256('what it should be'))
  try {
    await assert.rejects(installYtDlpNewest(dir, undefined, source), /did not match its published checksum/)
    assert.equal(await fs.readFile(path.join(dir, asset), 'utf8'), before, 'the working copy is untouched')
    assert.equal(await toolTrust(dir, asset), 'verified', 'and it is still the one that runs')
    assert.equal(
      readVerifiedTools(dir)[asset].version,
      YTDLP_VERSION,
      'the recorded version is still the one that was verified before'
    )
  } finally {
    server.close()
  }
})

test('the installers never reach for a moving target', async () => {
  const source = await fs.readFile(new URL('../src/main/engine/install-tools.ts', import.meta.url), 'utf8')
  assert.ok(!source.includes('releases/latest'), 'no download may follow a "latest" pointer')
  assert.ok(!source.includes('ffmpeg-release-essentials'), 'no download may follow the rolling gyan archive')
  assert.ok(source.includes('expectedSha256'), 'the download path has to know the digest it expects')
})

test('the release workflow builds with the same pins the app installs with', async () => {
  const workflow = await fs.readFile(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')
  assert.ok(workflow.includes(YTDLP_VERSION), `release.yml does not pin yt-dlp ${YTDLP_VERSION}`)
  assert.ok(workflow.includes(FFMPEG_BTBN_BUILD), `release.yml does not pin ${FFMPEG_BTBN_BUILD}`)
  assert.ok(workflow.includes(FFMPEG_GYAN_PACKAGE), `release.yml does not pin ${FFMPEG_GYAN_PACKAGE}`)
  assert.ok(workflow.includes(FFMPEG_BTBN_ASSET), `release.yml does not use ${FFMPEG_BTBN_ASSET}`)
})
