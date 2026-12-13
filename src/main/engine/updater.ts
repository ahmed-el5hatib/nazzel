import { EventEmitter } from 'node:events'
import { autoUpdater, type ProgressInfo, type UpdateInfo } from 'electron-updater'
import { canInstallNow, friendlyUpdateError, type UpdateState } from '../../shared/update-rules.js'

/**
 * App updates.
 *
 * Three rules shape this file:
 *  - a new version is looked for as soon as the app opens, and it downloads by
 *    itself, because hunting for a setting is not something a user should do to
 *    stay current;
 *  - an update never installs itself while a download is running, because
 *    restarting mid-download would throw away everything in flight;
 *  - the switch still exists for anyone who wants it, and the app says plainly
 *    what it found instead of updating silently.
 */

export type { UpdateState }

export interface UpdateStatus {
  enabled: boolean
  state: UpdateState
  currentVersion: string
  version: string | null
  percent: number | null
  error: string | null
  checkedAt: number | null
}

export interface UpdaterOptions {
  enabled: boolean
  currentVersion: string
  /** True only when it is safe to restart: nothing is downloading. */
  canInstall: () => boolean
  /** How often to look for a new version, in milliseconds. */
  intervalMs?: number
  /** Wait this long after launch before the first check. */
  firstCheckDelayMs?: number
  /** False in an unpackaged run, where there is no update feed to read. */
  canCheck?: () => boolean
}

const DEFAULT_INTERVAL_MS = 4 * 60 * 60 * 1000
// Nearly immediate on purpose: a new version should be visible when the app
// opens, not after the user has already settled into a task.
const DEFAULT_FIRST_DELAY_MS = 2_500
// A check that never answers must not leave the window saying "checking" for
// ever: a stalled network looks exactly like a slow one.
const CHECK_TIMEOUT_MS = 20_000

export class Updater extends EventEmitter {
  private status: UpdateStatus
  private timer: NodeJS.Timeout | null = null
  private firstTimer: NodeJS.Timeout | null = null
  private readonly options: UpdaterOptions
  private started = false

  constructor(options: UpdaterOptions) {
    super()
    this.options = options
    this.status = {
      enabled: options.enabled,
      state: options.enabled ? 'idle' : 'disabled',
      currentVersion: options.currentVersion,
      version: null,
      percent: null,
      error: null,
      checkedAt: null
    }
  }

  getStatus(): UpdateStatus {
    return { ...this.status }
  }

  /** Called once the window exists; safe to call again when the setting changes. */
  start(): void {
    if (this.started) return
    this.started = true

    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowDowngrade = false
    autoUpdater.allowPrerelease = false
    autoUpdater.logger = null

    autoUpdater.on('checking-for-update', () => this.set({ state: 'checking', error: null }))
    autoUpdater.on('update-available', (info: UpdateInfo) => {
      this.set({ state: 'available', version: info.version, percent: 0, checkedAt: Date.now() })
    })
    autoUpdater.on('update-not-available', () => {
      this.set({ state: 'up-to-date', version: null, percent: null, checkedAt: Date.now() })
    })
    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      this.set({ state: 'downloading', percent: Math.max(0, Math.min(100, Math.round(progress.percent))) })
    })
    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      this.set({ state: 'ready', version: info.version, percent: 100 })
    })
    autoUpdater.on('error', (err: Error) => {
      this.set({ state: 'error', error: friendlyUpdateError(err), percent: null })
    })

    this.applyEnabled()
  }

  setEnabled(enabled: boolean): UpdateStatus {
    this.status.enabled = enabled
    if (!enabled) {
      this.clearTimers()
      this.set({ state: 'disabled', percent: null, version: null })
    } else {
      this.set({ state: 'idle', error: null })
      this.applyEnabled()
    }
    return this.getStatus()
  }

  /** A manual check: reports failures to the caller instead of only to the UI. */
  async check(): Promise<UpdateStatus> {
    if (!this.status.enabled) {
      this.set({ state: 'disabled' })
      return this.getStatus()
    }
    if (this.options.canCheck && !this.options.canCheck()) {
      // An unpackaged run has no update feed: it must not pretend to check one.
      this.set({ state: 'idle', error: null })
      return this.getStatus()
    }
    try {
      this.set({ state: 'checking', error: null })
      await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS)
    } catch (err) {
      this.set({ state: 'error', error: friendlyUpdateError(err as Error) })
    }
    return this.getStatus()
  }

  /**
   * Restart and install. Refused while a download is running, with the reason,
   * so the UI can tell the user to come back when the queue is empty.
   */
  install(): { ok: boolean; reason?: string } {
    const verdict = canInstallNow(this.status.state, this.options.canInstall() ? 0 : 1)
    if (!verdict.ok) return verdict
    setImmediate(() => autoUpdater.quitAndInstall(false, true))
    return { ok: true }
  }

  stop(): void {
    this.clearTimers()
  }

  private applyEnabled(): void {
    if (!this.status.enabled) {
      this.clearTimers()
      return
    }
    const interval = this.options.intervalMs ?? DEFAULT_INTERVAL_MS
    this.firstTimer = setTimeout(() => {
      void this.check()
      this.timer = setInterval(() => void this.check(), interval)
    }, this.options.firstCheckDelayMs ?? DEFAULT_FIRST_DELAY_MS)
  }

  private clearTimers(): void {
    if (this.firstTimer) clearTimeout(this.firstTimer)
    if (this.timer) clearInterval(this.timer)
    this.firstTimer = null
    this.timer = null
  }

  private set(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit('status', this.getStatus())
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The update check timed out')), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}
