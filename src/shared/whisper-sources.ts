/**
 * The whisper.cpp archives Nazzel installs, and the digest each one must have.
 *
 * whisper.cpp publishes no checksum file for its release assets, so the digest
 * is written down here instead: the archives for the pinned build b5907 were
 * fetched once and hashed, and from then on a download that does not match is
 * refused. That is the same guarantee the other two helpers get from their
 * publisher's checksum list - the source of the number is the only difference.
 *
 * A new platform, or a new build, means a new line here. An archive with no
 * line is not installed at all, which is the point: no unverified executable.
 */

export interface WhisperArchiveSource {
  /** Release asset file name, as whisperArchiveName builds it. */
  name: string
  sha256: string
  /**
   * The digest of the whisper-cli inside that archive. Used to recognise a copy
   * installed before the app recorded digests: the same bytes, just older.
   */
  binarySha256: string
  /** What it is, for the failure message. */
  note: string
}

export const WHISPER_ARCHIVES: WhisperArchiveSource[] = [
  {
    name: 'whisper-bin-x64.zip',
    sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
    binarySha256: '5d6dfed3346283b7deda6059540903c9fcffb438bdb9691dbbef8703215e74ab',
    note: 'Windows x64'
  },
  {
    name: 'whisper-bin-ubuntu-x64.tar.gz',
    sha256: 'a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd',
    binarySha256: '83dc7b79be42a240583f83ee7f8ebfe7b5e06b527a8f217c18a1d4101d215dff',
    note: 'Linux x64'
  },
  {
    name: 'whisper-bin-ubuntu-arm64.tar.gz',
    sha256: 'da2e86ac058e1db0281167355428665b82c0d92e4506d186a3894bec55ceefef',
    binarySha256: '33f12cea6be50d77133f34c065c5cbf8bd85af585c037d8f03011b9f365a532c',
    note: 'Linux arm64'
  }
]

/** The digest the archive named `archive` must have, or null when none is known. */
export function whisperArchiveDigest(archive: string): string | null {
  const entry = WHISPER_ARCHIVES.find((candidate) => candidate.name === archive)
  return entry ? entry.sha256 : null
}

/** The digest the whisper-cli inside `archive` has, or null when none is known. */
export function whisperBinaryDigest(archive: string): string | null {
  const entry = WHISPER_ARCHIVES.find((candidate) => candidate.name === archive)
  return entry ? entry.binarySha256 : null
}

export function whisperArchivesByDigest(): Record<string, string> {
  const map: Record<string, string> = {}
  for (const entry of WHISPER_ARCHIVES) map[entry.name] = entry.sha256
  return map
}
