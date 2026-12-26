<img src="assets/brand/readme-header.png" alt="Nazzel" width="357" height="128">

# Nazzel · نزّل

A desktop download manager. Paste any link: files download over HTTP/HTTPS split across several
connections with pause and resume, and video links are handled by
[yt-dlp](https://github.com/yt-dlp/yt-dlp) with a format picker, an audio-only mode, subtitles,
and playlists or channels as a choice you make, not something that happens to you.

## Download

**[The latest release](https://github.com/ahmed-el5hatib/nazzel/releases/latest)** has four files.
The Windows build is the primary one.

| File | Platform | Size |
| --- | --- | --- |
| `Nazzel-Setup-<version>.exe` | Windows installer | ~188 MB |
| `Nazzel-<version>-portable.exe` | Windows, no install | ~174 MB |
| `nazzel_<version>_amd64.deb` | Debian, Ubuntu, Mint | ~192 MB |
| `Nazzel-<version>-x86_64.AppImage` | any Linux | ~229 MB |

The exact byte counts and SHA-256 digests for a release are on its own page.

The Windows build is not code-signed, so SmartScreen will warn the first time: choose
**More info**, then **Run anyway**.

الواجهة بالعربية، والتحميل بيكمّل من حيث وقف لو النت قطع أو البرنامج اتقفل واتفتح تاني.

![Nazzel download list showing every state](docs/screenshots/light-states.webp)

Removing a download stops it and deletes what it had written, including the partial file of a
job you paused and then removed. Pausing keeps the partial and resumes from that offset.

Every running download shows the same thing whichever engine is behind it: how much has
arrived out of the total, the percentage, the current speed and the time left. When the
size is not known up front the bar keeps moving and the row says the size is unknown,
rather than pretending to be a percentage.

*Six states in one list, each with its own colour, icon and label: stopped (red), paused (grey),
waiting (amber), downloading (blue), failed (red, a real HTTP 404), finished (green).*

![Empty state with the sprinting mouse](docs/screenshots/light-empty.webp)

*Nothing queued: the mouse runs off to fetch.*

![All caught up, with the diving mouse](docs/screenshots/light-done.webp)

*Everything finished: the mouse dives on the file.*

Light and dark are both built in; the switch is in the header, and the choice is remembered.
The same screens in dark are in `docs/screenshots/dark-*.webp`.

## Nazzel on Android

<img src="assets/brand/nazzel-android-qr.png" alt="QR code for the Android build" width="132" height="132" align="right">

The same download manager on a phone, distributed as an APK rather than through a store.

**https://github.com/ahmed-el5hatib/nazzel-android/releases/latest/download/nazzel-android.apk**

That address always downloads the newest Android build, so it never needs updating. Scan the code
with a phone camera, or open the link on the phone and install from the browser: Android will ask
once to allow installs from that source, because the build is not signed by a certificate
authority. The Android repository is
[ahmed-el5hatib/nazzel-android](https://github.com/ahmed-el5hatib/nazzel-android), and it is the
place to read what the phone build does and does not do yet.

## Install

**Windows** (the primary build): download `Nazzel-Setup-<version>.exe` and run it. SmartScreen
will warn about an unknown publisher - the build is not signed - so choose *More info* then
*Run anyway*. There is a portable `Nazzel-<version>-portable.exe` if you would rather not install.

**Linux**: both packages are attached to the same release, and both carry their own copy of
yt-dlp and ffmpeg.

```bash
# Debian, Ubuntu, Mint and anything else with dpkg
sudo apt install ./nazzel_<version>_amd64.deb

# AppImage, no installation at all
chmod +x Nazzel-<version>-x86_64.AppImage
./Nazzel-<version>-x86_64.AppImage
```

The `chmod +x` is not optional: a file downloaded from a browser arrives without the execute
bit, and the AppImage will refuse to start until it has one.

The Linux build is the same app and the same feature set, built from the same code. It gets
less polish than the Windows build, and if the Linux job fails the Windows release still ships.

## Updates

Nazzel can check for a new version by itself and offer it. It is on unless you turn it
off in **Settings**, where the same card has a **Check now** button and shows what it
found: up to date, downloading, or ready to install.

![The Updates card in Settings](docs/screenshots/updates-settings.webp)

You should not have to open Settings to find out, and you should not have to do anything
either. A couple of seconds after the app opens it looks for a newer version, and if there
is one a popup says so with the version and what it is doing - downloading by itself, or
ready to install - and offers **تحديث** or **لاحقًا**. Dismiss it and the strip at the top of
the window keeps showing the state. When there is nothing newer, the window stays quiet.

![The update popup when a new version exists](docs/screenshots/update-popup.webp)

![The update banner on the main window](docs/screenshots/update-banner.webp)

Two limits are deliberate. It never restarts the app while a download is queued or
running - if an update is ready, the button says so and refuses until the queue is
clear. And the builds are not code-signed, so Windows will show the SmartScreen warning
again for the downloaded update, exactly as it did the first time you installed; if that
nagging is not worth it, switch the check off and update by hand from the releases page.

## Browser extension

Send what you are looking at straight to the queue: the video on a YouTube page, or
the file behind a link. Chrome and Edge, installed unpacked from this repository.

![The Browser extension section in Settings](docs/screenshots/extension-settings.webp)

The installer carries the extension, so there is nothing to download separately:

1. **Settings → Browser extension** shows the folder it lives in. Press **Copy path**.
2. Press **Edge** or **Chrome** to ask Windows for the extensions page, turn on
   **Developer mode**, choose **Load unpacked**, and paste the path.
3. Paste the **token** from the same screen into the extension's options, and press
   **Test connection**. It should answer "Connected to Nazzel".

A browser will not install an unpacked extension without that last click from you, and
Nazzel does not try to get around it. Once loaded, the toolbar button sends the page
you are on, and the right-click menu sends the file behind any link.

Built from source instead of the installer? The same steps work with the `extension`
folder from the repo - see [extension/README.md](extension/README.md).

### Taking over browser downloads

The extension can hand a download to Nazzel instead of letting the browser keep its own
copy. It is a switch in the extension's options, **off unless you turn it on**.

![The takeover switch in the extension options](docs/screenshots/takeover-options.webp)

With it on, a download that starts in the browser is offered to Nazzel first. Nazzel only
takes a link it can actually fetch: an `http` or `https` URL, with the app running and the
token accepted. Only after Nazzel says yes does the extension cancel the browser's own copy,
and it removes the cancelled entry so the browser's download list is left clean. If Nazzel is
closed, the token is wrong, or the link is something Nazzel will not take, the browser keeps
downloading the file and a notification says why the handover did not happen. Nothing is
dropped on the floor.

The app is still reached the same way: the loopback port and the bearer token from
**Settings -> Browser extension**. No web page can reach it.

### Watching the clipboard

Nazzel can take a link you copy and put it straight in the queue, so a download does not need
the Add bar. It is a switch in Settings, **off unless you turn it on**.

![The clipboard switch in Settings](docs/screenshots/clipboard-settings.webp)

Only a whole clipboard value counts, and only when it is an `http` or `https` address whose
path ends in a file type Nazzel can fetch (an installer, an archive, a document, a video, an
audio file). Anything else is ignored: a sentence that contains a link, a page address, a
video watch page, a `ftp://` or `file://` path. Ignored text is not stored anywhere, and the
app keeps no history of what was on the clipboard. The only thing remembered is the last value
it saw, in memory, so it does not re-read an unchanged clipboard, plus the links it already
took so the same one is never queued twice. Both are dropped when the app closes.

When it takes a link the window flashes and a notification names the file and the host, so a
job never appears out of nowhere. A link the browser extension has just handed over is not
taken a second time, and neither is one that is already in the queue.

## What it does

- **Any file over HTTP/HTTPS.** The size and range support are probed first, then the file is
  split into byte ranges fetched in parallel, the way a download accelerator does it.
- **Pause, resume, survive a crash.** Per-range progress is written to a small state file next
  to the `.nzlpart` partial download, so an interrupted download continues where it stopped
  instead of starting again. A killed process, a dropped connection and a closed app all resume,
  and a retry always produces the whole file: what the partial really holds wins over what the
  state file claims, so a crash at the wrong moment cannot leave a hole of zeros in the middle.
  A finished row tells the truth too: if its file was moved or deleted, or it sits on a drive that
  is not plugged in, the row says it cannot find it instead of just reading "saved". If the download
  folder itself was deleted, adding a link builds it again rather than turning the link away.
- **A queue.** Add as many links as you like; the number of simultaneous downloads is a setting.
  When a connection drops and takes several rows with it, **Retry failed** puts every failed and
  stopped row back in the queue at once, each with its own folder and options. **Pause all** stops
  the running rows *and* marks the waiting ones paused, so nothing starts behind your back;
  **Resume all** puts them back. The status bar says how much room is left on the disk the
  downloads are saved to.
  Pasting a whole message is fine too: when the text holds one link, the link is what gets added,
  and text with several links points you at **Add multiple links** instead of guessing. A link that
  is already queued or downloading is not added a second time, so pressing Add twice cannot put two
  copies of the same file on the disk.
- **Video links.** YouTube, Vimeo, and everything else yt-dlp supports. Formats are listed
  before the download starts: best quality, specific resolutions, a concrete stream, or
  audio-only. See [YouTube: audio, subtitles and playlists](#youtube-audio-subtitles-and-playlists).
- **Audio only as a real choice.** MP3 or M4A at a bitrate you pick (128, 192, 256, 320 kbps
  for MP3), or the original stream untouched when ffmpeg is not installed.
- **Subtitles.** The languages the video actually has are listed, real tracks first and
  automatic captions in a separate group marked as worse. The subtitle file lands next to
  the media as `.srt`, or `.vtt` when ffmpeg is not there to convert it.
- **Playlists and channels.** The count and the first 25 titles are shown, and the whole list
  is one explicit choice with per-item checkboxes for a subset. A single video stays a single
  video: a `&list=` on the link offers the list behind a button instead of expanding it.
- **Sensible fallbacks.** Servers that ignore `Range` get a single stream. Servers that
  compress the response are decompressed. A connection that drops mid-range is retried from
  the byte it reached. Existing files are never overwritten (`report.pdf`, `report (1).pdf`).
- **Room is checked first.** Before the first byte, the app asks the destination device how much
  space it has and keeps 64 MB of it free. A file that cannot fit is refused with both numbers -
  how big the file is and how much is left - instead of writing until the disk fills. A resume is
  only asked for the bytes it still has to fetch, and a server that will not say how big the file
  is is never turned away over a size nobody knows.
- **Download again.** The arrow on a finished row puts the same link back in the queue with the
  folder, quality, subtitles and transcript choice it was given the first time. That is the way
  back from a file that was deleted, a folder that moved, or a drive that is not plugged in.
- **Helper installs.** yt-dlp, ffmpeg and whisper.cpp can be installed from Settings into the
  app's own folder, no system PATH editing. Each one is pinned to a known version and checked
  against a digest before it is used - the publisher's checksum file for yt-dlp and ffmpeg, a
  recorded digest for whisper.cpp, which publishes none - and a file that does not match is
  never run. yt-dlp also has a **Newest** button for when the sites it reads have moved on: it
  asks GitHub which release is newest, checks that release's own checksum, and leaves the copy
  already installed untouched if anything does not line up.

## YouTube: audio, subtitles and playlists

![A YouTube link with its formats and the subtitle picker](docs/screenshots/youtube-video.webp)

*A video link: formats, the languages it actually has, and the list it sits in offered behind a button.*

![Audio-only mode with MP3 and a bitrate](docs/screenshots/youtube-audio.webp)

*Audio only: MP3 or M4A at a bitrate you choose.*

**Audio.** The video/audio switch above the format list turns any video into an audio
download. MP3 offers 128, 192, 256 and 320 kbps, M4A up to 256, and "original" keeps the
stream as served with no re-encoding and no ffmpeg needed.

**Subtitles.** The picker lists what the video has. Real tracks come first; automatic
captions are a separate group that says they are worse, because they are. The subtitle file
is written beside the media, so `Clip.mp4` gets `Clip.ar.srt`.

**Playlists and channels.** Paste a playlist or channel link and Nazzel shows how many videos
are inside and the first 25 titles, with a checkbox each. The button then says exactly what it
will do: `Add playlist (5)` for the whole list, `Add playlist (3)` after you untick two.

![A playlist with its count, titles and a chosen subset](docs/screenshots/youtube-playlist.webp)

A playlist downloads to the quality you pick, and the pick is one rule for the whole list:
best, a cap at 1080p, 720p or 480p, or audio only. The same panel is where you choose which
items to include, so a 200-video course can come down as 720p MP3-free video for the ten you
actually want.

![The playlist panel with its quality picker](docs/screenshots/playlist-quality.webp)

**A playlist arrives as one thing.** It downloads into a folder named after the playlist, with
the files inside, so you can open it and watch without extracting anything. If you would rather
have a single file to send someone, turn on **Save a whole playlist as one archive** in Settings
and the same folder is packed into one zip named after the playlist, then removed once the
archive is written. Either way the name comes from the playlist title with the characters a
filesystem refuses taken out, and it comes out the same every time, so an interrupted download
resumes into the folder it started instead of opening a second one beside it. A playlist that
breaks at video seven keeps the six it saved: pressing retry fetches only what is missing, the
count in the row still says how many videos the playlist has, and nothing is downloaded twice.

![The playlist archive switch in Settings](docs/screenshots/playlist-archive-setting.webp)

*Five videos, three ticked, and the button counts them.*

A watch link that happens to carry `&list=` downloads that one video. The list is offered as
"open the list and pick from it", never expanded behind your back.

![Two finished jobs, one audio with a subtitle and one playlist](docs/screenshots/youtube-done.webp)

*Finished rows say what they did: `MP3 192k`, `ترجمة ar`, `3 ملف`.*

## Backup and restore

**Settings → Backup and restore** writes the settings and every row of the queue into one JSON
file, wherever you choose to put it. The downloads themselves are not in it: the file is a few
kilobytes, and it is meant to be small enough to keep on a USB stick.

Importing merges. Nothing on the queue is deleted and nothing is doubled: a link that is already
queued is counted and skipped, so importing the same file twice changes nothing. A finished row
comes back finished and says so plainly when its file is not on this machine; a download that was
mid-flight comes back waiting, because its partial file did not travel with the backup. The
bridge token stays this machine's, and a download folder that does not exist here is ignored in
favour of the one that does.

The file is checked before anything is imported. A file that is not a Nazzel backup, one written
by a newer version, and a row that is not an `http`/`https` link are all refused or skipped with a
sentence that says which.

## Scheduled downloads

Set a future date and time in the clock field next to **Add download**. The time uses
this device's local timezone. Leave the field blank to join the normal queue. The
scheduled row shows when it is due and does not take a download slot while waiting.

![A scheduled file waiting in the queue](docs/screenshots/2-scheduled-download.webp)

Keep Nazzel running and the device awake for an on-time start. Nazzel does not wake the
computer or launch itself. The schedule stays in the queue across restarts, and an overdue
job starts when Nazzel can next run it. The time is the earliest start, not a guarantee
that a download slot will be free then. This is a one-time start, not a recurring window
or an automatic stop time.

## Bulk paste and history search

Choose **Add multiple links** and paste up to 100 HTTP or HTTPS file links, separated by
spaces or new lines. The preview shows how many are ready and how many are duplicates,
invalid, or recognized video pages. Choose **Queue** to add the ready files. Use the
regular Add bar for YouTube, playlists, and format selection.

![Bulk link preview](docs/screenshots/1-bulk.webp)

Use **Search downloads** to find saved queue entries by title, host, or URL. It works
with the All, In progress, and Finished tabs, and clearing the search restores the list.
Arabic is matched the way people write it rather than the way it was stored: "محاضره" finds
"محاضرة", "احمد" finds "أحمد", vowel marks and the letter-stretching dash are ignored, and
Arabic-Indic digits match plain ones.

![History search](docs/screenshots/2-history-search.webp)

## Media sniffer

A page can have a dozen files on it and no download button worth clicking. Paste the page
address and press **Media sniffer** beside the Add bar: Nazzel reads the page and lists every
file on it that it can save - video, audio, images, PDFs, documents, archives and installers.

![The media sniffer listing everything on a page](docs/screenshots/light-sniffer.webp)

Everything is ticked to begin with, each row can be unticked, and the button counts what will
be queued before anything is fetched. Only known file types are listed, so a link to another
page can never end up in your folder as an HTML file. Relative links are resolved against the
page's own address, including after a redirect, and a link that is already a single file comes
back as that one file.

It reads the markup: anchors, images (including `srcset` and lazy-loaded ones), video and audio
tags, poster images, social preview metadata and enclosure links. A page that builds itself
with JavaScript has nothing in its markup to read, and the dialog says so rather than showing
an empty list and leaving you to wonder.

## Local transcription

Tick **تفريغ** next to Add, or turn on *Transcribe every finished download* in Settings, and
Nazzel writes a transcript beside the file when the download finishes: `name.srt` and
`name.txt`, made on your own machine by whisper.cpp. Nothing is uploaded - there is no account,
no key and no request.

![A finished download with its transcript](docs/screenshots/light-transcribe.webp)

Settings installs whisper.cpp and the model in one click: Base by default (about 141 MB), Tiny
if you want it small and quick, Small when the audio is difficult. ffmpeg does the extraction
step, so it is needed too. The build it installs is pinned and its archive is checked against a
recorded digest before anything is extracted; if the copy on disk is not that build, Nazzel
does not run it and Settings offers to install it again. The audio is pulled out to a temporary 16 kHz mono wav, transcribed,
and the temporary file is deleted; the download itself is never touched. If whisper fails, the
file is still saved and the row says what went wrong.

Transcribing a long recording takes longer than downloading it did, so the row shows whisper's
own percentage and the bar fills with it, rather than one sentence that never changes and reads
as stuck.

A transcript that fails, or one the app closed in the middle of, is not a dead end: the row
turns into a button that runs it again, without downloading the file a second time. A playlist
with the box ticked gets a transcript for every video in it, not only the last one.

Whisper has one failure worth knowing about: on audio it cannot read, it sometimes locks onto a
single phrase and repeats it for the whole recording. The app notices that and marks the row
**تفريغ مش واضح** rather than handing you a page of nonsense as if it were a transcript.

## Lecture profile

**بروفايل محاضرة** beside the Add bar is one switch for a course: type the course name and every
download goes into a folder of that name under your download directory, at 1080p, with the
subtitles the video actually has, and with a local transcript written beside it.

![The lecture profile with a course name](docs/screenshots/light-lecture.webp)

Arabic subtitles are taken first, then English; an automatic track is only used when the video
has no real one. The folder name is cleaned for Windows (no separators, no reserved names), so a
course called `CS 101: Intro/Networks` becomes `CS 101 Intro Networks`. A blank name still gets a
folder, `محاضرات`, rather than dumping the files loose.

### Typefaces

The Arabic window is set in **Cairo**, which ships inside the app rather than being fetched from a
font service, so it looks the same offline. The wordmark beside the logo is **Aref Ruqaa**, used
there and nowhere else: Ruqaa is calligraphy and stops being readable at the sizes the rest of the
interface uses. Both are SIL Open Font License. Noto Sans Arabic stays behind Cairo for any glyph
it does not carry, and the English window keeps the system face.

## Interface language

The window speaks Arabic and English. The **EN** button in the header switches, and the choice
is remembered. Every screen, dialog, button, tooltip and message is written in both languages,
including the errors the download engine raises, so a link that needs yt-dlp or a page that
answers 404 says so in the language you are reading. The one thing that stays as it is, in both
windows, is the raw output of yt-dlp and ffmpeg in the log panel: it is the tools' own words and
it is what makes a log worth reading when something breaks.

![The English interface](docs/screenshots/light-english.webp)

## Portable

The portable Windows build needs no installation, and now it keeps everything beside itself:
settings, the queue, the downloaded tools and the models all live in a `Nazzel-data` folder next
to the `.exe`. Copy the folder to a USB stick, run it on another machine, and nothing of Nazzel
is left behind when you unplug it - the status bar says which folder it is using.

## Speed limits

In **Settings → Download speed limits**, set a shared global cap for direct HTTP/HTTPS
files, or enter an exact hostname and its cap per line (for example, `cdn.example.com 512`).
Values use KiB/s. A global `0` and an empty host list leave the app unlimited. Multiple downloads
and split connections share the same limits. Host rules use the original link's hostname,
not a redirect target or a wildcard. When both caps apply, both are enforced.

![Download speed limits in Settings](docs/screenshots/1-speed-settings.webp)

These caps pace file data processed by Nazzel. They are not a network-wide cap or a total
traffic quota. Browser downloads and video jobs handled by yt-dlp are not capped.

## Settings

| Setting | Meaning |
| --- | --- |
| Save downloads to | destination folder |
| Connections per download | 1–16 parallel ranges (default 8) |
| Downloads at the same time | 1–5 (default 2) |
| Use browser cookies for YouTube | passes `--cookies-from-browser` to yt-dlp, which helps when YouTube asks to confirm you are not a bot |

## Status

Version 0.1.59. Working today, on Windows and Linux:

- Any HTTP/HTTPS file, split across several connections, with pause, resume and retry.
- YouTube and other video sites through yt-dlp: a format picker, audio-only as MP3 or M4A
  or the original stream, subtitles in the languages the video actually has, and playlists
  or channels as an explicit choice - a single video link never expands into a queue.
- A queue with a concurrency limit, saved history, light and dark themes, Arabic and English.
- Scheduled downloads, one shared speed cap, and the browser extension carried inside the
  installer, which can take over a download the browser starts.
- Local transcription with whisper, on this machine.
- A backup of the settings and the queue in one file, room checked before a download starts, and
  a finished row that can be fetched again.
- The app checks for its own updates and offers them.

Not there yet, and not pretending otherwise: a macOS build, and code signing on either
platform - so both installers warn the first time.

## Build from source

### Requirements

- Windows 10/11 or Linux. macOS is untested and has no published build.
- Node.js 18 or newer
- ffmpeg is optional. Without it, video downloads are limited to a single progressive file
  (usually 720p), MP3/M4A conversion is unavailable (audio-only still works as the original
  stream), and subtitles are saved as `.vtt` instead of `.srt`. Settings can install it on
  Windows.

### Run it

```bash
npm install
npm start
```

`npm run dev` starts it with hot reload for UI work. `npm run build` produces `out/`.

To make a single-file installer later, add
[electron-builder](https://www.electron.build/) and point it at `out/`; it is not wired up yet.

### How it works

```
src/main/engine/probe.ts        one request to learn size, range support, real file name
src/main/engine/http-download.ts segmented download, resume state, retries, single-stream fallback
src/main/engine/ytdlp.ts        yt-dlp discovery, format/subtitle/playlist listing, download
src/shared/video-plan.ts        what a link is, and the format/playlist/subtitle decisions
src/main/engine/manager.ts      the queue: what runs, what pauses, what resumes
src/main/index.ts               Electron main process, IPC, settings, tool installs
src/preload/index.ts            the narrow bridge the UI is allowed to use
src/renderer/                   React + TypeScript interface
tests/                          engine tests against a local server that logs every request
```

The engine has no Electron dependency, which is why it can be tested headlessly with `node --test`.

Resume works like this: each byte range keeps its own offset. Every 250 ms the offsets are
written to `<file>.nzlpart.json`. On resume the ranges continue from those offsets, after the
server confirms the file is the same one (same total size and `ETag` when present). Two rules
keep that honest: every offset is cut back to the bytes the partial file actually holds, because
a crash can land between writing bytes and saving the state, and a partial whose state no longer
matches the server is thrown away and fetched again from zero, with the reason written to the log.
Retrying a file whose earlier attempt left a bigger partial behind truncates it first, so the
retry cannot fail on trailing bytes that belong to nothing.

### Tests

```bash
npm test
```

The suite starts a local HTTP server that can throttle, drop connections and ignore ranges, then
checks:

- a download from a server without range support
- four parallel ranges that really overlap in time, tile the file exactly, and beat the serial time
- pause and resume, asserting the resume re-fetches less than the whole file
- resume after the downloader process is `SIGKILL`ed mid-download
- retry after a dropped connection, a 404, a redirect, an unknown content length
- the server-supplied file name, and never overwriting an existing file
- the video decisions: a single video never expands, a playlist is only a playlist when the
  plan says so, item ranges, bitrates, subtitle parsing and playlist dumps

## License

MIT — see [LICENSE](LICENSE).

Thanks to [mohammed-moshii](https://github.com/mohammed-moshii), who reported a bug in Nazzel.
