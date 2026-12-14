/**
 * One name for a playlist, the same one every time.
 *
 * Playlist titles arrive with slashes, colons, emoji and question marks, and a
 * filesystem will not take all of them. This turns any title into a name that
 * Windows, macOS and Linux all accept, and it turns the same title into the
 * same name, so a resumed download finds the folder it started rather than
 * opening a second one beside it.
 */

/** Characters Windows refuses, plus the ones that break a path elsewhere. */
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f]/g

/** Names Windows reserves for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/** Long enough for a title, short enough for every filesystem and path limit. */
const MAX_LENGTH = 80

export function sanitizeFolderName(raw: string, fallback = 'playlist'): string {
  let name = (raw ?? '')
    // Emoji and other pictographs are not a filename problem on their own, but
    // they are on Windows in some locales and they make a name hard to type, so
    // they go the same way as the illegal characters.
    .replace(/[\u{1F000}-\u{1FAFF}\u{2190}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(ILLEGAL, ' ')
    // Collapse runs of whitespace, including the newlines a pasted title carries.
    .replace(/\s+/g, ' ')
    .trim()
    // A trailing dot or space is legal to write and illegal to open on Windows.
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '')

  if (name.length > MAX_LENGTH) {
    name = name.slice(0, MAX_LENGTH).replace(/[.\s]+$/, '')
  }
  if (!name) name = fallback
  if (RESERVED.test(name)) name = `${name}_`
  return name
}

/** The archive that sits beside a playlist folder, named after it. */
export function archiveNameFor(folderName: string): string {
  return `${sanitizeFolderName(folderName, 'playlist')}.zip`
}
