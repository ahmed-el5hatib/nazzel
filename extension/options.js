const DEFAULT_PORT = 47821
const portInput = document.getElementById('port')
const tokenInput = document.getElementById('token')
const statusEl = document.getElementById('status')

function say(text, kind) {
  statusEl.textContent = text
  statusEl.className = kind || ''
}

// The page opens with nothing selected. A browser can restore a selection when
// it reopens a tab, and a stray highlight over a button reads as a broken
// control rather than a focused one.
window.addEventListener('DOMContentLoaded', () => {
  const selection = window.getSelection()
  if (selection) selection.removeAllRanges()
})

const takeoverInput = document.getElementById('takeover')

chrome.storage.local.get({ port: DEFAULT_PORT, token: '', takeover: false }).then((stored) => {
  portInput.value = String(stored.port)
  tokenInput.value = stored.token
  takeoverInput.checked = Boolean(stored.takeover)
})

document.getElementById('save').addEventListener('click', async () => {
  const port = Math.min(65535, Math.max(1024, Number(portInput.value) || DEFAULT_PORT))
  const token = tokenInput.value.trim()
  portInput.value = String(port)
  await chrome.storage.local.set({ port, token, takeover: takeoverInput.checked })
  const extra = takeoverInput.checked ? ' Browser downloads will be handed to Nazzel.' : ''
  say(token ? `Saved.${extra}` : 'Saved, but a token is still needed.', token ? 'ok' : 'bad')
})

document.getElementById('test').addEventListener('click', async () => {
  const port = Number(portInput.value) || DEFAULT_PORT
  const token = tokenInput.value.trim()
  if (!token) {
    say('Paste the token first.', 'bad')
    return
  }
  try {
    const response = await fetch(`http://127.0.0.1:${port}/ping`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    const body = await response.json().catch(() => ({}))
    if (response.ok && body.ok) say(`Connected to Nazzel ${body.version}.`, 'ok')
    else if (response.status === 401) say('The token does not match the app.', 'bad')
    else say(body.error || `The app answered HTTP ${response.status}.`, 'bad')
  } catch {
    say(`Nothing answered on 127.0.0.1:${port}. Is Nazzel running, and is the port right?`, 'bad')
  }
})
