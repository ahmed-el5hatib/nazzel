# Changelog

One entry per release, newest first. Sizes are the two files attached to the
GitHub release: the Setup first, the portable second.

## 0.1.2 - 2026-12-12

- A browser extension (Chrome and Edge, Manifest V3) that hands the page you are
  on to the app with one click: the video on a YouTube page, or the file behind a link.
- The app now listens for it on `127.0.0.1` only, with a token every request must
  carry. Requests that come from a web page are refused.
- Settings has a **Browser extension** section: connection state, the port, the token
  with a copy button, and a way to generate a new token.
- Extension docs, with separate unpacked-install steps for Edge and Chrome.

## 0.1.1 - 2026-12-12

- yt-dlp and ffmpeg now ship inside the app, so YouTube works on a fresh install
  (v0.1.0 had no yt-dlp in the package and saved the web page instead of the video).
- A video link can no longer be saved as a file at any layer, and a `text/html`
  answer on a video URL is treated as a failure.
- yt-dlp failures explain themselves in Arabic instead of failing silently.
- Settings can update yt-dlp on its own, because YouTube breaks extractors regularly.
- Light theme is the default on a fresh install, and the first frame is light.
- The enabled button is readable again: 5.33:1, and the disabled state 6.15:1
  (it was 1.48:1).
- Assets: Setup 176,096,478 bytes, portable 163,106,850 bytes.

## 0.1.0 - 2026-12-12

- First release: any file over HTTP, split across up to 16 connections, with resume,
  pause, retry, a queue with a concurrency limit, and a saved history.
- YouTube and other video sites through yt-dlp, with a format picker and audio-only.
- Arabic and English interface, light and dark themes.
- Assets: Setup 122 MB, portable 111 MB.
