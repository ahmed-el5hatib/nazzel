/**
 * The decisions around updating, kept apart from electron-updater so they can be
 * tested without an app instance.
 */

import { bi } from './i18n-error.js'

export type UpdateState =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error'

/** Statuses that mean something is still moving and a restart would hurt. */
export const BUSY_JOB_STATUSES = ['queued', 'probing', 'downloading', 'processing'] as const

/**
 * electron-updater's messages are developer-shaped. These are the cases a user
 * can act on; anything else is passed through unchanged rather than hidden.
 */
export function friendlyUpdateError(err: Error | string | null | undefined): string {
  const message = err instanceof Error ? err.message : String(err ?? '')
  if (!message) {
    return bi('حصل خطأ مش معروف أثناء البحث عن تحديث.', 'Something went wrong while looking for an update.')
  }
  if (/timed out|timeout/i.test(message)) {
    return bi(
      'السيرفر ماخدش وقت كفاية للرد — جرّب تحديث تاني بعد شوية.',
      'The server did not answer in time — try checking again in a while.'
    )
  }
  if (/net::|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network|ECONN/i.test(message)) {
    return bi('تعذّر الوصول للسيرفر — اتأكد من النت وجرّب تاني.', 'Could not reach the server — check the connection and try again.')
  }
  if (/404|latest\.yml|Cannot find|no published versions/i.test(message)) {
    return bi('مفيش نسخة جديدة معروضة على GitHub دلوقتي.', 'There is no published release on GitHub right now.')
  }
  if (/APPIMAGE|not an AppImage/i.test(message)) {
    return bi(
      'التحديث التلقائي بيشتغل من نسخة مركّبة (Setup أو AppImage)، مش من نسخة مطوّر.',
      'Automatic updates work in an installed build (Setup or AppImage), not in a developer run.'
    )
  }
  return message
}

/**
 * A check that finished without reporting anything. The library can do that
 * when it declines to look or when its answer is lost, and the window used to
 * simply go quiet, which reads as "nothing to see" rather than "no answer".
 */
export function checkWithoutAnswer(): string {
  return bi(
    'البرنامج ماقدرش يتأكد إن فيه تحديث — جرّب "اتأكد من التحديث" تاني بعد شوية.',
    'The app could not confirm whether there is an update - try "Check now" again in a while.'
  )
}

export function canInstallNow(state: UpdateState, busyJobs: number): { ok: boolean; reason?: string } {
  if (state !== 'ready') return { ok: false, reason: 'There is no downloaded update to install yet.' }
  if (busyJobs > 0) {
    return { ok: false, reason: 'There is a download running. Finish or pause it first, then install the update.' }
  }
  return { ok: true }
}

export interface BannerInput {
  enabled: boolean
  state: UpdateState
  /** Dismissed for this run of the app only. */
  dismissed: boolean
  version: string | null
}

/**
 * Whether the main window shows the "there is a new version" banner. Off when
 * updates are switched off, after "later", and when there is nothing newer.
 */
export function shouldShowBanner(input: BannerInput): boolean {
  if (!input.enabled || input.dismissed) return false
  if (!input.version) return false
  return input.state === 'available' || input.state === 'downloading' || input.state === 'ready'
}
