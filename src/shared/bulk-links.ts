import { isVideoUrl } from './video-hosts.js'

export const MAX_BULK_LINKS = 100
export function parseBulkLinks(text: string) {
  const urls: string[] = []
  let invalid = 0
  let duplicates = 0
  let videoPages = 0
  const seen = new Set<string>()
  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    try {
      if (!/^https?:\/\//i.test(token)) throw new Error()
      const url = new URL(token)
      if (url.username || url.password) throw new Error()
      url.hash = ''
      if (isVideoUrl(url.href)) { videoPages++; continue }
      if (seen.has(url.href)) { duplicates++; continue }
      seen.add(url.href)
      urls.push(url.href)
    } catch { invalid++ }
  }
  return { urls, invalid, duplicates, videoPages }
}

export function matchesHistory(job: { title: string; host: string; url: string }, query: string): boolean {
  const haystack = `${job.title}\n${job.host}\n${job.url}`.normalize('NFKC').toLowerCase()
  return query.normalize('NFKC').toLowerCase().trim().split(/\s+/).every((word) => haystack.includes(word))
}
