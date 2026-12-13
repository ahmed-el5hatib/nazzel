export function bytes(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  if (value < 1024) return `${Math.round(value)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = value / 1024
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit++
  }
  return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${units[unit]}`
}

export function speed(value: number | null | undefined): string {
  if (!value || value < 1) return ''
  return `${bytes(value)}/s`
}

export function eta(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return `${hours}h ${minutes}m left`
  if (minutes > 0) return `${minutes}m ${secs}s left`
  return `${secs}s left`
}

export function percent(job: { downloadedBytes: number; totalBytes: number | null }): number {
  if (!job.totalBytes || job.totalBytes <= 0) return 0
  return Math.min(100, Math.max(0, (job.downloadedBytes / job.totalBytes) * 100))
}

export function duration(seconds: number | null | undefined): string {
  if (!seconds) return ''
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const secs = total % 60
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

export function relativeTime(timestamp: number | null, lang: 'ar' | 'en' = 'ar'): string {
  if (!timestamp) return ''
  const diff = Date.now() - timestamp
  const ar = lang !== 'en'
  if (diff < 60_000) return ar ? 'دلوقتي' : 'just now'
  if (diff < 3_600_000) {
    const n = Math.floor(diff / 60_000)
    return ar ? `قبل ${n} دقايق` : `${n} min ago`
  }
  if (diff < 86_400_000) {
    const n = Math.floor(diff / 3_600_000)
    return ar ? `قبل ${n} ساعات` : `${n} h ago`
  }
  return new Date(timestamp).toLocaleDateString()
}
