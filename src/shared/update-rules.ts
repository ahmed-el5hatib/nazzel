/**
 * The decisions around updating, kept apart from electron-updater so they can be
 * tested without an app instance.
 */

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
  if (!message) return 'حصل خطأ مش معروف أثناء البحث عن تحديث.'
  if (/timed out|timeout/i.test(message)) {
    return 'السيرفر ماخدش وقت كفاية للرد — جرّب تحديث تاني بعد شوية.'
  }
  if (/net::|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network|ECONN/i.test(message)) {
    return 'تعذّر الوصول للسيرفر — اتأكد من النت وجرّب تاني.'
  }
  if (/404|latest\.yml|Cannot find|no published versions/i.test(message)) {
    return 'مفيش نسخة جديدة معروضة على GitHub دلوقتي.'
  }
  if (/APPIMAGE|not an AppImage/i.test(message)) {
    return 'التحديث التلقائي بيشتغل من نسخة مركّبة (Setup أو AppImage)، مش من نسخة مطوّر.'
  }
  return message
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
