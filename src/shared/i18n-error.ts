/**
 * One message, two languages.
 *
 * The engine does not know which language the window is showing, so a message
 * it raises carries both halves and the window picks one. The separator is a
 * character that cannot appear in either sentence.
 */
export const BI_SEPARATOR = '\u001f'

export function bi(ar: string, en: string): string {
  return `${ar}${BI_SEPARATOR}${en}`
}

/** Split a message that may carry an English half; null when it does not. */
export function splitBi(message: string): { ar: string; en: string } | null {
  const at = message.indexOf(BI_SEPARATOR)
  if (at === -1) return null
  return { ar: message.slice(0, at), en: message.slice(at + 1) }
}

/**
 * Electron wraps a failed IPC call as `Error invoking remote method 'x': Error: …`,
 * which would otherwise end up in front of the sentence shown to the person.
 */
export function stripIpcPrefix(message: string): string {
  const match = /^(?:Error invoking remote method '[^']*': )?(?:Error: )?/.exec(message)
  return match && match[0] ? message.slice(match[0].length) : message
}
