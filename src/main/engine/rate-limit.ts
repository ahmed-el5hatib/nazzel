import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'

import type { RateLimits } from './types.js'

function rate(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.min(1_000_000, Math.floor(value)) : 0
}

export function normalizeRateLimits(value: Partial<RateLimits> | null | undefined): RateLimits {
  const hostsKiBps: Record<string, number> = Object.create(null)
  for (const [raw, rawRate] of Object.entries(value?.hostsKiBps ?? {}).slice(0, 100)) {
    const host = raw.trim().toLowerCase()
    const cap = rate(rawRate)
    if (cap && /^[a-z0-9.-]+$/.test(host) && host.length <= 253) hostsKiBps[host] = cap
  }
  return { globalKiBps: rate(value?.globalKiBps), hostsKiBps }
}

/** One rate budget shared by every direct HTTP transfer, including parallel ranges. */
export class DownloadRateLimiter {
  private limits = normalizeRateLimits(null)
  private globalNext = 0
  private hostNext = new Map<string, number>()

  setLimits(limits: RateLimits): void {
    this.limits = limits
    this.globalNext = 0
    this.hostNext.clear()
  }

  maxChunk(host: string): number {
    const global = this.limits.globalKiBps
    const local = this.limits.hostsKiBps[host] ?? 0
    const cap = Math.min(global || Infinity, local || Infinity)
    return Number.isFinite(cap) ? Math.max(1, Math.min(16_384, Math.floor(cap * 128))) : Infinity
  }

  async acquire(host: string, count: number, stopped: () => boolean): Promise<boolean> {
    while (!stopped()) {
      const global = this.limits.globalKiBps
      const local = this.limits.hostsKiBps[host] ?? 0
      if (!global && !local) return true
      const now = performance.now()
      const wait = Math.max(0, global ? this.globalNext - now : 0, local ? (this.hostNext.get(host) ?? 0) - now : 0)
      if (wait <= 0) {
        if (global) this.globalNext = now + count * 1000 / (global * 1024)
        if (local) this.hostNext.set(host, now + count * 1000 / (local * 1024))
        return true
      }
      await sleep(Math.max(1, Math.min(100, wait)))
    }
    return false
  }
}
