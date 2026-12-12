# Nazzel browser extension

One click on the toolbar button hands the page you are on to the Nazzel app: the
video on a YouTube page, or the file behind a link. The app shows it in its queue
and downloads it like any other row.

Chrome and Edge. Manifest V3. It is installed unpacked from this repository, and
there is no store listing and none planned.

![The Browser extension section in Nazzel settings](../docs/screenshots/extension-settings.webp)

## Load it (unpacked, on purpose)

If you installed Nazzel with the Setup, you do not need this folder at all: the
installer already put a copy in your app data, and **Settings → Browser extension**
shows the path, a copy button, and the two steps. The instructions below are for a
build from source, or for copying the folder somewhere else.

Unpacked is how this extension ships, on purpose. It is not on the Chrome Web Store or
the Edge Add-ons store and it is not going to be: the code lives in this public
repository and that is the distribution. Nothing is uploaded anywhere, nothing phones
home, and you can read every line of what runs in your browser before you load it.

The trade-off is that it does not auto-update. After a `git pull` (or a fresh
download), open the extensions page and press the reload button on the Nazzel card.

### Edge

1. Install and open Nazzel. Go to **Settings → Browser extension** and leave the bridge
   on. Note the **port** (47821 unless you changed it) and copy the **token**.
2. Open `edge://extensions`.
3. Turn on **Developer mode** in the left sidebar.
4. Click **Load unpacked** and choose this `extension` folder.
5. Click **Details** on the new Nazzel card → **Extension options**, paste the port and
   the token, **Save**, then **Test connection**. It should say "Connected to Nazzel".
6. Pin the icon: the puzzle-piece button next to the address bar → the pin beside Nazzel.

### Chrome

1. Same first step: copy the port and token from **Settings → Browser extension**.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose this `extension` folder.
5. Right-click the Nazzel icon → **Options** (or the card's **Details → Extension
   options**), paste the port and token, **Save**, **Test connection**.
6. Pin it from the puzzle-piece menu so the button sits on the toolbar.

After either path the button is one click away on every page.

## Use it

- **On a video page** (YouTube, Vimeo, Dailymotion, Twitch): click the button. The
  page URL goes to the app as a video job and yt-dlp resolves the formats.
- **On a page that is itself a file** (a PDF, a zip, an installer): click the button
  and that URL goes over as a file.
- **On any other page**: right-click the link you want → **Send this link to Nazzel**.
  If the page has a single video or audio element, the toolbar button finds it.

A notification confirms what was added, or says why nothing was.

## How it talks to the app

The app listens on `127.0.0.1` only, on one port, and every request must carry the
token from its Settings. The extension has exactly one network destination:
`http://127.0.0.1:<port>/`. There is no analytics, no remote code, and no server of
ours anywhere.

The alternative, native messaging, would be stronger against other programs running
as the same user, but it needs the installer to register a host manifest in the
registry and a fixed extension id. A loopback port plus a token needs none of that
and works the same in Chrome and Edge. What it does not protect against is malware
already running as you: anything that can read your files can read the token out of
the app's settings. That is the honest limit.

## What it does not do

- Nothing runs on a page until you click. There is no content script, no page
  scanning in the background, and no history access. The page is read on demand
  through `activeTab`, which the browser grants only for the click itself.
- It does not touch cookies, logins, or the page's own requests.

## Firefox

It does not work as-is. Firefox's MV3 does not support `background.service_worker`,
which is how this extension is built, so the background script has to be converted
to `background.scripts`, and an add-on id (`browser_specific_settings.gecko.id`) is
needed for a permanent install. The rest — the action, the context menus, the
loopback call — would carry over. Untested, so treat it as a port, not a claim.
