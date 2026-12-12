/**
 * Nazzel's browser side.
 *
 * One click, one request, and that request goes to 127.0.0.1 and nowhere else.
 * Nothing runs on a page until you click the toolbar button or a menu item, and
 * no page content is ever sent: only a URL and the title of the tab.
 */

const DEFAULT_PORT = 47821
const REQUEST_TIMEOUT_MS = 4000

/** Pages that are a video rather than a file. The app does the rest with yt-dlp. */
const VIDEO_HOST =
  /^https?:\/\/(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|dailymotion\.com|twitch\.tv)\//i

/** Extensions that mean "this link is a file, not a page". */
const FILE_EXT =
  /\.(?:zip|rar|7z|tar|t?gz|bz2|xz|iso|dmg|exe|msi|apk|deb|rpm|appimage|pdf|docx?|xlsx?|pptx?|odt|ods|epub|mobi|mp3|m4a|flac|wav|ogg|opus|aac|mp4|m4v|mkv|webm|avi|mov|wmv|flv|3gp|m3u8|torrent|json|csv|tsv|srt|vtt|bin|jar|whl|nupkg|vsix|img|vhd)$/i

async function config() {
  const stored = await chrome.storage.local.get({ port: DEFAULT_PORT, token: '' })
  return { port: Number(stored.port) || DEFAULT_PORT, token: String(stored.token || '') }
}

async function post(payload) {
  const { port, token } = await config()
  if (!token) {
    throw new Error('No token yet. Open this extension\'s options and paste the token from Nazzel → Settings.')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let response
  try {
    response = await fetch(`http://127.0.0.1:${port}/queue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: controller.signal
    })
  } catch {
    throw new Error(`Nazzel is not answering on 127.0.0.1:${port}. Is the app open?`)
  } finally {
    clearTimeout(timer)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.ok) {
    throw new Error(body.error || `Nazzel refused that (HTTP ${response.status})`)
  }
  return body.job
}

function badge(text, color) {
  chrome.action.setBadgeBackgroundColor({ color })
  chrome.action.setBadgeText({ text })
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 3000)
}

function notify(title, message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/128.png',
    title,
    message
  })
}

function succeeded(job) {
  badge('✓', '#0b7a58')
  notify('Added to Nazzel', job?.title || 'The download is in the queue')
}

function failed(message) {
  badge('!', '#b42318')
  notify('Nazzel did not take it', message)
}

/** Reads the page only when asked, in the tab that is open, and returns a URL. */
async function probe(tabId) {
  if (!tabId) return null
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId },
      func: findTarget,
      args: [FILE_EXT.source]
    })
    return result?.result ?? null
  } catch {
    return null
  }
}

/** Injected into the page on demand. Must be self-contained. */
function findTarget(extSource) {
  const fileExt = new RegExp(extSource, 'i')
  const absolute = (value) => {
    try {
      return new URL(value, location.href).href
    } catch {
      return null
    }
  }
  const media = [...document.querySelectorAll('video, audio')]
    .map((el) => absolute(el.currentSrc || el.src || el.querySelector('source')?.src || ''))
    .filter(Boolean)
  if (media.length) return { url: media[0], name: document.title || null }

  const links = [...document.querySelectorAll('a[href]')]
    .map((a) => ({ href: absolute(a.href), text: (a.textContent || '').trim() }))
    .filter((link) => link.href && fileExt.test(new URL(link.href).pathname))
  if (links.length === 1) return { url: links[0].href, name: links[0].text || null }

  return null
}

/** The one thing a click does: work out what this page offers, then send it. */
async function handleAction(tab) {
  const pageUrl = tab?.url || ''
  if (!/^https?:\/\//i.test(pageUrl)) {
    failed('This tab is not a web page, so there is nothing to download.')
    return
  }
  try {
    if (VIDEO_HOST.test(pageUrl)) {
      succeeded(await post({ url: pageUrl, kind: 'video', title: tab.title || null }))
      return
    }
    const found = await probe(tab.id)
    if (found?.url) {
      succeeded(await post({ url: found.url, kind: 'file', title: found.name || tab.title || null }))
      return
    }
    if (FILE_EXT.test(new URL(pageUrl).pathname)) {
      succeeded(await post({ url: pageUrl, kind: 'file', title: tab.title || null }))
      return
    }
    failed('No video or file on this page. Right-click a link and pick "Send this link to Nazzel".')
  } catch (err) {
    failed(err instanceof Error ? err.message : String(err))
  }
}

chrome.action.onClicked.addListener(handleAction)

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'nazzel-link',
    title: 'Send this link to Nazzel',
    contexts: ['link']
  })
  chrome.contextMenus.create({
    id: 'nazzel-page',
    title: 'Send this page to Nazzel',
    contexts: ['page', 'video', 'audio']
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const target = info.menuItemId === 'nazzel-link' ? info.linkUrl : tab?.url
  if (!target) {
    failed('There was no link under the pointer.')
    return
  }
  const kind = VIDEO_HOST.test(target) ? 'video' : 'file'
  post({ url: target, kind, title: tab?.title || null })
    .then(succeeded)
    .catch((err) => failed(err instanceof Error ? err.message : String(err)))
})


/**
 * Browser download takeover.
 *
 * Off unless the user switches it on. The order here matters more than anything
 * else in this file: Nazzel is asked FIRST, and the browser's own download is
 * cancelled only after the app has accepted the job. If the app is closed, the
 * token is wrong, or it refuses the URL, nothing is cancelled and the browser
 * keeps downloading exactly as it would have. A download that goes nowhere is
 * much worse than one that stayed in Chrome.
 */
async function takeoverDecision(item) {
  const stored = await chrome.storage.local.get({ takeover: false, port: DEFAULT_PORT, token: '' })
  if (!stored.takeover) return { take: false, reason: 'off' }
  if (!stored.token) return { take: false, reason: 'no-token' }
  const url = item.finalUrl || item.url || ''
  // blob:, data:, file: and extension pages are not things the app can fetch.
  if (!/^https?:\/\//i.test(url)) return { take: false, reason: 'not-http' }
  try {
    const job = await post({ url, kind: 'file', title: null })
    return { take: true, job }
  } catch (err) {
    return { take: false, reason: err instanceof Error ? err.message : String(err) }
  }
}

chrome.downloads.onCreated.addListener((item) => {
  void (async () => {
    const decision = await takeoverDecision(item)
    if (!decision.take) {
      // Anything but the switch being off is worth saying out loud once, so the
      // user knows why the browser kept the download.
      if (decision.reason && decision.reason !== 'off') {
        notify('Nazzel did not take it, so the browser is downloading it', decision.reason)
      }
      return
    }
    try {
      await chrome.downloads.cancel(item.id)
      // Erase it from the browser's list too, or a cancelled stub sits there.
      await chrome.downloads.erase({ id: item.id })
    } catch {
      /* if it already finished, there is nothing left to cancel */
    }
    succeeded(decision.job)
  })()
})

// The end-to-end test drives the same function the click listener calls, because a
// toolbar click cannot be synthesised from a test harness. Not used in normal use.
globalThis.__nazzelTestHandleAction = handleAction
globalThis.__nazzelTestTakeover = takeoverDecision
