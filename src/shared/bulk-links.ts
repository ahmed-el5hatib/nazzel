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

/**
 * The form two Arabic words have to share before they can be compared.
 *
 * People type a name the way they say it, and the same word is written several
 * ways: hamza or none, teh marbuta or heh, alef maqsura or yeh, with or without
 * the vowel marks, and often with Arabic-Indic digits. None of that changes what
 * the word means, so a search for "محاضره" has to find "محاضرة" and "احمد" has to
 * find "أحمد".
 */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064A')
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .toLowerCase()
}

export function matchesHistory(job: { title: string; host: string; url: string }, query: string): boolean {
  const haystack = foldForSearch(`${job.title}\n${job.host}\n${job.url}`)
  return foldForSearch(query)
    .trim()
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}
