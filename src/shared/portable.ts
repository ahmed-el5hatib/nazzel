/**
 * Portable mode: run from a folder, keep everything in that folder.
 *
 * The portable Windows build unpacks itself and sets PORTABLE_EXECUTABLE_DIR to
 * the place the .exe is sitting. Putting the settings, the queue and the
 * downloaded tools next to it is what makes a USB stick work: unplug it and
 * nothing of Nazzel is left on the machine.
 */

export const PORTABLE_DATA_FOLDER = 'Nazzel-data'

export function portableDataDir(env: Record<string, string | undefined>): string | null {
  const dir = (env['PORTABLE_EXECUTABLE_DIR'] ?? '').trim()
  if (!dir) return null
  const separator = dir.includes('\\') ? '\\' : '/'
  const trimmed = dir.replace(/[\\/]+$/, '')
  if (!trimmed) return null
  return `${trimmed}${separator}${PORTABLE_DATA_FOLDER}`
}
