/**
 * Is there room for this file?
 *
 * A download that fills the disk does not fail cleanly. It writes until the
 * write fails, which leaves a partial file and, on Windows, a machine that
 * cannot do much else. The check happens before the first byte is written.
 *
 * It only refuses when both numbers are known: a server that will not say how
 * big the file is must not be turned away over a size nobody knows, and a
 * device that will not report its free space is not evidence that it has none.
 */

/**
 * Room kept free. A download that lands exactly on zero leaves the app unable
 * to write its own queue file, and the operating system in a state the person
 * has to fix by hand.
 */
export const DISK_RESERVE_BYTES = 64 * 1024 * 1024

export interface Room {
  ok: boolean
  /** null when the device would not say. */
  freeBytes: number | null
  /** null when the server would not say, or said nothing usable. */
  neededBytes: number | null
}

export function roomFor(
  freeBytes: number | null | undefined,
  neededBytes: number | null | undefined,
  reserveBytes: number = DISK_RESERVE_BYTES
): Room {
  const free = typeof freeBytes === 'number' && Number.isFinite(freeBytes) ? freeBytes : null
  const needed = typeof neededBytes === 'number' && Number.isFinite(neededBytes) ? neededBytes : null
  if (free === null || needed === null || needed <= 0) {
    return { ok: true, freeBytes: free, neededBytes: needed }
  }
  const reserve = typeof reserveBytes === 'number' && Number.isFinite(reserveBytes) && reserveBytes > 0 ? reserveBytes : 0
  return { ok: free - needed >= reserve, freeBytes: free, neededBytes: needed }
}
