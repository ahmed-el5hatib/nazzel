# Changelog

## 0.1.59 - 2026-12-26

- **Retry every failed row at once.** A network that drops takes a whole batch with it: five rows
  fail together and pressing play on each one is busywork. The toolbar now offers *Retry failed*
  with the count, and every failed or stopped row goes back in the queue keeping its link, its
  folder and its options. A finished row is not touched.
- **Pause all, and resume all.** *Pause all* stops every running row and marks the waiting ones
  paused too, so the queue does not start the next one the moment a slot frees up - which is what
  pausing one row at a time used to do, one after another. Partials are kept, as with a single
  pause, and *Resume all* puts everything back.
- **The status bar says how much room is left** on the device the downloads are saved to, asked
  again when the folder changes and when the queue starts or stops moving. A device that will not
  report its free space simply leaves the number out.
- **Installing ffmpeg works again.** The build the app asks for was deleted upstream: BtbN keeps
  only a handful of autobuilds (the pinned 11 December one was gone by 26 December) and gyan no
  longer publishes `ffmpeg-9.1-essentials_build.zip`, so Settings would have downloaded a 404 and
  reported a failure. The app now asks for BtbN's current build and gyan's current
  `ffmpeg-release-essentials.zip`, both still verified against the publisher's checksum before
  anything is run.
- The Linux build stopped taking the release with it when an upstream ffmpeg mirror moved. The
  pinned BtbN autobuild from 11 December was deleted upstream by 26 December and gyan stopped
  publishing its tar.xz, so the Linux job found nothing to download and failed after the Windows
  job had already uploaded. The build now tries the pinned build, then BtbN's rolling tag (still
  checked against that release's own checksum file), then gyan's zip - each verified before it is
  used - so a mirror moving on costs a slower build instead of a missing release.

## 0.1.58 - 2026-12-24

- The queue can be saved and read back. Settings has a **Backup and restore** card: *Save a
  backup* writes one JSON file with the settings and every row of the queue, and *Restore a
  backup* reads one back in. The downloads themselves are not in it - the file is a few
  kilobytes - but the hundred links someone collected are no longer lost when the app is
  uninstalled, the profile is reset, or the machine is replaced.
- Importing adds and never overwrites. A link that is already in the queue is counted and
  skipped, so importing the same file twice changes nothing. A row that was finished comes back
  finished, and says plainly that its file is not on this machine when it is not. A download that
  was mid-flight comes back waiting, because its partial file did not travel with the backup. The
  bridge token stays this machine's, and a download folder that does not exist here is ignored in
  favour of the one that does.
- A file that cannot fit on the disk is refused before it starts. The app asks the destination
  device how much room it has, keeps 64 MB of it free, and says how big the file is and how much
  is left instead of writing until the disk fills and leaving a partial file behind. A resume
  only asks for the bytes it still has to fetch, and a server that will not say how big the file
  is is not turned away over a size nobody knows.
- A finished row can be downloaded again: the arrow beside *Show in folder* puts the same link
  back in the queue with the folder, the quality, the subtitles and the transcript choice it was
  given the first time. It is the way back from a deleted file, a moved folder or a drive that is
  not plugged in.
- Assets: Setup 196,955,014 bytes, portable 182,196,109 bytes, AppImage 240,638,490 bytes, deb 201,861,248 bytes

## 0.1.57 - 2026-12-19

- whisper.cpp is verified the way the other two helpers are. Its archive has to match a recorded
  digest before a single file is extracted from it, and the copy on disk is only run when it is
  the build that was verified. whisper.cpp publishes no checksum file, so the digests for the
  pinned build b5907 - Windows x64, Linux x64, Linux arm64 - are written down in the source; an
  archive with no recorded digest is refused rather than installed.
- A whisper.cpp installed by an older build is recognised by its bytes: if it is exactly the
  pinned build it keeps working, so nobody has to reinstall something that was already right.
  Anything else is refused, and Settings says which.
- The Settings cards for yt-dlp, ffmpeg and whisper.cpp now say "Not usable" with the reason
  when a copy fails its check, instead of "Not installed" sitting next to a warning.
- Assets: Setup 196,951,398 bytes, portable 182,190,922 bytes, AppImage 240,634,393 bytes, deb 201,837,168 bytes

## 0.1.56 - 2026-12-18

- Adding a link that is already queued or downloading no longer makes a second job. The clipboard
  route always refused the duplicate; the Add bar did not, so pressing Add twice started two
  downloads of the same file and left two copies on disk. Both routes now use one check, and the
  message says the link is already on its way.
- An add error is shown once, under the link box, instead of twice: the same sentence used to appear
  inline and again as a banner. In a bulk paste it flashed once per failed link.

## 0.1.55 - 2026-12-18

- A link pasted inside a message is accepted. Copying "شوف الفيديو ده https://…" from WhatsApp and
  dropping it in the Add bar used to fail with "that does not look like a link"; the single link in
  the text is now taken as the link. Text holding more than one link says so and points at
  "كذا لينك مع بعض" instead of picking one.
- Network failures read as sentences instead of OpenSSL and socket text. A secure connection that
  fails, a host that cannot be found, a server that refuses or drops the connection, and a timeout
  each have their own Arabic and English line in the row.

## 0.1.54 - 2026-12-18

- Searching the history now matches Arabic the way people type it. The search folded nothing before,
  so "محاضره" found nothing while "محاضرة" was in the list, and "احمد" missed "أحمد". Both sides are
  now folded the same way: alef with hamza or madda to alef, alef maqsura to yeh, teh marbuta to heh,
  waw and yeh with hamza to their plain letters, vowel marks and tatweel removed, and Arabic-Indic
  digits read as plain ones. English matching is unchanged.

## 0.1.53 - 2026-12-18

- Adding a link no longer refuses when the download folder was deleted. Nazzel makes the folder
  again and downloads as usual; it only stops when the folder cannot be created at all, which is
  what an unplugged drive or a place it may not write actually looks like. Before, deleting the
  Downloads folder turned every new link away with "pick another place in Settings".
- The message for a folder that disappears mid-download now offers both ways out, retry (which
  rebuilds it) and Settings, instead of only Settings.

## 0.1.52 - 2026-12-18

- A finished row no longer claims a file that is not there. When the app opens it checks the files
  its completed jobs point at, and a row whose file was moved, deleted, or lives on a drive that is
  not connected says "مش لاقي الملف على الجهاز دلوقتي" instead of only "اتحفظ". A playlist row says
  how many of its files are missing, and the row keeps its completed status because the download
  did finish.
- A playlist retry rebuilds its folder when the folder was deleted between attempts, and counts
  only what it actually fetched this time.

## 0.1.51 - 2026-12-17

- Retry now always produces the whole file. The resume state is written every 250 ms and the bytes
  reach the partial file first, so a crash at the wrong moment left a state that claimed more than
  the file held; the retry then resumed past the missing bytes and the finished file carried a hole
  of zeros. Every offset is now cut back to what the partial really holds before anything is fetched.
- A retry after an earlier attempt left a bigger partial behind used to fail every time with
  "Incomplete download: 5242880 of 2097152 bytes". The partial is truncated when there is no state
  to resume from, so the retry starts clean.
- A partial whose state no longer matches the server (size or ETag changed) starts again from zero
  and says why in the log, instead of silently jumping back to 0%.
- A playlist that broke halfway keeps the videos it saved: pressing retry fetches only what is
  missing, the row counts the whole playlist instead of only the retry's files, and nothing is
  downloaded twice.

## 0.1.50 - 2026-12-17

- A long transcript no longer looks stuck. whisper reports its own progress, and the row shows it:
  the bar fills to that percentage and the line reads "التفريغ شغّال على الجهاز — 42%" instead of
  one sentence that never changes while a lecture is being transcribed.

## 0.1.49 - 2026-12-15

- yt-dlp can be brought up to the newest release from Settings: the yt-dlp card now has a
  "Newest" button beside the version it is running. It asks GitHub which release is newest,
  takes only the tag out of that answer, builds the download address from the tag, and
  compares the binary with the checksum list published for that same release. A release
  that does not match is refused with the reason, and the copy already installed keeps
  working untouched.
- The pinned build is still what a fresh install gets. The newest release is one deliberate
  click, never a background update.
- Assets: Setup 196,949,301 bytes, portable 182,188,712 bytes, AppImage 240,634,511 bytes, deb 201,735,288 bytes

## 0.1.48 - 2026-12-15

- The tool installer no longer fetches from a moving target. yt-dlp is pinned to its
  2026.12.06 release and the address is built from that tag, instead of following
  `releases/latest`; ffmpeg comes from the pinned 2026-12-11 BtbN build or gyan's 9.1
  essentials package, instead of the rolling essentials archive.
- Every helper download is checked against the publisher's own SHA-256 list before it is
  allowed to take its name: yt-dlp's `SHA2-256SUMS`, BtbN's `checksums.sha256`, gyan's
  `.sha256` sidecar. A file that does not match is deleted and the install fails with the
  reason, leaving whatever was installed before untouched.
- A helper download only follows https, and only to the hosts those downloads come from
  (github.com, its release-asset hosts, gyan.dev, huggingface.co). The rule is checked on
  every redirect, so a chain cannot walk an https link down to http or across to a host
  nobody approved.
- A downloaded tool is run only while its digest still matches the one the installer
  verified. A file in the tools folder that was never verified, or that changed since,
  is not executed: Settings shows that its copy failed its integrity check and offers to
  install it again. The copy shipped inside the app is used when no verified download is
  present.
- Assets: Setup 196,948,963 bytes, portable 182,187,497 bytes, AppImage 240,630,218 bytes, deb 201,920,964 bytes

## 0.1.47 - 2026-12-15

- The queue file is written beside itself and renamed into place. A save that is cut off - the
  process killed, the disk full, the machine losing power - used to leave a truncated file and no
  queue on the next launch; now the file on disk is either the old queue or the new one, never half
  of either. A test proves the previous queue survives a save that cannot complete.
- The Android build is linked from the README and from About, with a QR code beside the link. The
  address is the one that always points at the newest Android release, so it does not need updating
  when a new build ships.

## 0.1.45 - 2026-12-14

- A playlist now arrives as one thing. It downloads into a folder named after the playlist, with
  the files inside, so it opens and plays without extracting anything.
- A new switch in Settings, "Save a whole playlist as one archive", packs that folder into a single
  zip named after the playlist instead, for sending to someone or archiving. The folder is removed
  only after the archive is written and holds at least as many files as the download reported.
- The name comes from the playlist title with the characters a filesystem refuses removed, cut to a
  length a path can hold, and it is the same name every time, so a resumed download fills the folder
  it started rather than opening a second one beside it.

## 0.1.44 - 2026-12-13

- A queue file that names a state this build does not have now keeps its job and shows it as
  failed, instead of the row falling back at draw time alone. The window already stopped blanking
  on an unknown state; this makes the state itself sane, so the tabs count it and the filters find
  it. One more test covers it.

## 0.1.43 - 2026-12-13

- The time column in the log panel follows the window now instead of the operating system's
  language, so the Arabic window reads its own way while the numbers stay Latin, the same digits
  the rest of the interface uses.

## 0.1.42 - 2026-12-13

- A download folder that exists but cannot be written to - a permissions change, a folder owned by
  another account, a drive mounted read-only - is now named before the download starts, in the
  same way as a folder that is missing, instead of failing inside the engine after the job was
  already in the list.

## 0.1.41 - 2026-12-13

- A download whose stored status is one this version does not know - a queue file written by an
  older or newer build - used to blank the whole window: the row threw while drawing and React
  took the tree down with it. An unknown status now falls back to the failed row, so the list
  always draws and the rest of the queue stays usable.
- The README is brought back in line with the app: the main list, the empty state and the English
  window are new screenshots taken with the current typefaces, and a short section says which
  faces the app ships and why Ruqaa is only on the wordmark.

## 0.1.40 - 2026-12-13

- Cairo's line box was generous, so Arabic text blocks sat further apart than the old face and
  the dialogs grew by about forty pixels. The Arabic window now uses one notch tighter line
  height: the dialogs come back down to 471 pixels from 497, and a job row is 71 pixels, which is
  shorter than the 86 it was before Cairo rather than taller. Nothing overlaps or clips.

## 0.1.39 - 2026-12-13

- The Arabic window is set in Cairo, bundled with the app rather than loaded from the internet.
  Noto Sans Arabic stays behind it for any glyph Cairo does not carry, and the English window keeps
  the system face.
- The Arabic wordmark beside the logo is Aref Ruqaa, calligraphy used only there: it is the one
  place in the app where a display face is legible.
- The two dialogs that were still English - adding several links at once, and the media sniffer -
  now speak Arabic, and so do the tooltips on the window and the rows, the notification, and the
  folder picker's title.
- The README no longer claims more than is true about the two languages: it says every screen,
  dialog, button, tooltip and message is written in both, and that raw yt-dlp and ffmpeg output in
  the log panel stays as the tools printed it.

## 0.1.38 - 2026-12-13

- A message about a failed action used to arrive wrapped in the program's internal wording and
  with both languages in it at once: "Error invoking remote method ... Error: <Arabic><English>".
  The window now shows only the sentence, in the language the window is in. This is the banner
  that appears when adding a link fails, including the missing-folder message from 0.1.37.

## 0.1.37 - 2026-12-13

- When the download folder is gone - an external drive unplugged, a folder renamed - adding a
  link now says so straight away, in the app's own words, and points at Settings. Before, the
  download started and then failed somewhere inside the engine with a message that did not
  explain anything.
- "Open folder" in the same situation says the folder is not there and that the drive may not be
  connected, and the folder picker's title follows the window's language instead of staying
  English in the Arabic one.

## 0.1.36 - 2026-12-13

- A long download history no longer holds the window blank while it is drawn. The first
  screenful appears at once and the rest fill in, top down, in small chunks.
- A row that has not changed is no longer redrawn five times a second while something else is
  downloading, and rows scrolled out of sight skip layout and paint until they come back.
  With a 300-item history the first row was on screen in about 96 ms instead of 140 ms, and the
  whole list in 163 ms instead of 211 ms, on this machine.

## 0.1.35 - 2026-12-13

- The main window's job rows read Arabic: the status pills, the size and host and time line, the
  tabs with their counts, the buttons, the search box, the done strip and the footer. Sizes, hosts
  and file names stay left to right inside the sentence, and the window's layout did not move.
- A failure that was stored as English before this release shows its Arabic sentence now. The
  translation happens when the row is drawn, so a history that predates the bilingual engine reads
  Arabic without being rewritten; a message with no translation is left exactly as it was.
- The log panel speaks the app's language for the lines the app writes itself. Raw yt-dlp and ffmpeg
  output stays as the tools printed it, because that is what makes a log worth reading.
- The start-time field no longer shows an English date pattern in the Arabic window: the native
  control cannot be told the language, so its placeholder is covered with an Arabic label.
- "download manager" beside the logo is "مدير تحميلات" in Arabic.
- A queue file the app cannot read is moved aside instead of being overwritten by the next save.

## 0.1.34 - 2026-12-13

- Arabic sentences inside Settings read right to left. The window's boxes stay left to right, as
  decided, but an Arabic sentence laid out as a left-to-right paragraph put any Latin token in it at
  the wrong end of the line: "MP3" arrived before the sentence that introduced it, and a hint with
  two file names in it came out jumbled. Text blocks and cards now carry their own direction, in the
  Arabic window only.
- Two lines were reworded so no Arabic sentence carries two Latin tokens: the ffmpeg line and the
  hint under the transcription switch.

## 0.1.33 - 2026-12-13

- Settings is fully in the window's language now. Three things were still English inside it: the
  note under the model picker ("The default. Good on clear speech."), the line that says where
  yt-dlp was found ("on PATH", "installed by Nazzel"), and that is all of them.
- Number fields follow the dark theme. The global speed cap and the bridge port were drawn as white
  boxes on the dark panel, with the value barely visible. The theme now also tells the system which
  way round it is, so scrollbars and native controls match it.

## 0.1.32 - 2026-12-13

- Settings speaks the window's language. It was the last window still English-only in an app that
  is Arabic first: every section head, field label, hint, switch, tool state, button and the
  update line now follows the language the window is set to. Brand and tool names stay as they are.

## 0.1.31 - 2026-12-13

- The About window speaks the window's language. It was English whatever the window was set to,
  in an app that is Arabic first.
- The messages the app flashes after an action follow the same rule: "you are on the newest
  version", "new token", "install failed" and the reason an update could not be installed used to
  arrive in English in an Arabic window. A failure that carries both languages now shows the half
  the window is in, instead of both halves and the separator between them.

## 0.1.30 - 2026-12-13

- An update check that finishes without an answer now says so. It used to leave the card quiet, so
  a person who pressed "Check now" got nothing back at all. The card now says the app could not
  confirm whether there is an update, and to try again in a while.
- The Updates card is English, and the messages the engine raises carry both languages. It was
  showing the whole bilingual string, Arabic half and separator included; it now shows its own
  language.

## 0.1.29 - 2026-12-13

- A download that stopped because the app closed now says so. It came back as a paused row that
  looked exactly like one the person had paused on purpose, with no hint that pressing play would
  carry on from where it stopped. The row explains itself now, in both languages, and the
  explanation goes away once it is running again.

## 0.1.28 - 2026-12-13

- Adding a video that is already in the folder no longer claims a download happened. The library
  finds the file, writes nothing, and the row used to say "Saved" for a second copy that does not
  exist. The row now says the file was already there, in both languages.

## 0.1.27 - 2026-12-13

- Every failure message the window can show now carries both languages. The file-save messages
  added in 0.1.26, the update-check messages, and the hints for a video that will not download
  were Arabic-only, so an English window showed an Arabic sentence in the middle of English rows.
  The window now picks the half that matches the language it is showing.

## 0.1.26 - 2026-12-13

- A download that cannot be saved now says what to do about it. A folder that is gone, a folder
  the app is not allowed to write in, a full disk, a name the file system refuses, a file another
  program is holding open: each one used to put a raw English system error in an Arabic window.
  The message now names the problem and, where there is one, the fix.

## 0.1.25 - 2026-12-13

- The update check can no longer sit on "checking" for ever. A check that the updater library
  finishes without a word now settles instead of pretending to still be looking, a late word from
  a check already given up on cannot pull the window back to "checking", and a check that times
  out says so in Arabic like the rest of the window.
- Removing a job now cleans its partial files out of the folder it was saved into, not only out of
  the download folder, so a cancelled lecture leaves nothing behind in its course folder.
- The updater has tests of its own for the first time: eight cases over a stand-in for the library.

## 0.1.24 - 2026-12-13

- "Transcribe every finished download" now covers every download: a link taken from the
  clipboard or handed over by the browser extension used to skip the switch entirely.
- The whisper installer's archive filter is tested for both platforms, and the Windows archive
  was checked against the real download: it keeps whisper-cli.exe and the libraries it loads.

## 0.1.23 - 2026-12-13

- Updates are looked for again. The check was being started from the "new bridge token" action
  instead of from the app's own start, so a normal launch never looked for a new version at all.
- An update check that never answers now gives up after twenty seconds and says so, instead of
  leaving the window saying "checking" for ever.
- A transcript that is running says so: the row shows a moving bar and "transcribing on this
  machine", instead of a full bar at 100% that reads as finished.
- The empty window and the sniffer's "nothing found" message now say what to try next,
  including the case of a page that needs a login.

## 0.1.22 - 2026-12-13

- A transcript that fails, or that the app closed in the middle of, can be run again from the
  row; the download is never repeated for it. A playlist gets a transcript for every video in
  it, not just the last one.
- Sniffed links now carry the page they were found on, so a host that refuses hotlinked files
  serves them instead of answering 403.

## 0.1.21 - 2026-12-13

- Portable: the portable build keeps its settings, queue, tools and models in a Nazzel-data
  folder beside the exe, so a USB stick carries the whole app and the machine keeps nothing.

## 0.1.20 - 2026-12-13 (never released)

- The interface speaks English as well as Arabic: a button in the header switches, the choice
  is remembered, and the messages the engine raises carry both languages. The release build for
  this version was cancelled when 0.1.21 was pushed while it was pending, so it was never
  published; everything in it is in 0.1.21.

## 0.1.19 - 2026-12-13

- Lecture profile: one switch takes a course name and saves every download into a folder of
  that name, at 1080p, with the subtitles the video has and a local transcript beside it.

## 0.1.18 - 2026-12-13

- Local transcription: a تفريغ box on any download, or a switch in Settings, writes name.srt
  and name.txt beside the finished file, made on your machine with whisper.cpp. Nothing is
  uploaded. A transcript whisper looped on is marked, not passed off as text.

## 0.1.17 - 2026-12-13

- Media sniffer: paste a page address and Nazzel lists every file on it - video, audio,
  images, PDFs, documents and archives - each with a checkbox, before anything is queued.
  A page link is never offered, so nothing can arrive as an HTML file by mistake.

One entry per release, newest first. Sizes are the two files attached to the
GitHub release: the Setup first, the portable second.

## 0.1.16 - 2026-12-12

- Set a global or per-host speed limit for direct HTTP/HTTPS downloads, shared across
  jobs and parallel connections. Both are unlimited by default. yt-dlp jobs are unchanged.
- Assets: Setup 196,687,708 bytes, portable 181,930,320 bytes, AppImage 240,236,555 bytes, deb 201,591,128 bytes

## 0.1.15 - 2026-12-12

- Add a batch of up to 100 HTTP or HTTPS file links with a count and preview before queuing.
- Search the saved queue by file title, host or URL in any queue tab.
- Assets: Setup 196,686,639 bytes, portable 181,932,087 bytes, AppImage 240,236,633 bytes, deb 201,590,648 bytes

## 0.1.14 - 2026-12-12

- Set an optional local start time when adding a download. The job waits without occupying
  a slot, keeps its time across restarts, and starts when due and a slot is free. Blank
  still uses the normal queue; a past date is rejected by the Add form.
- Assets: Setup 196,685,547 bytes, portable 181,930,741 bytes, AppImage 240,232,574 bytes, deb 201,590,436 bytes

## 0.1.13 - 2026-12-12

- Copying a download link can now put it straight in the queue. A new switch in Settings,
  off by default, watches the clipboard for a link that is unambiguously a file: an http or
  https address whose path ends in a file type Nazzel can fetch. Everything else is ignored,
  and nothing else from the clipboard is stored, kept or sent anywhere.
- When it takes a link the window flashes and a notification names the file and the host, so a
  download never appears out of nowhere. The same link is only taken once, and a link the
  browser extension just handed over is not queued a second time.
- Assets: Setup 196,684,647 bytes, portable 181,931,352 bytes, AppImage 240,232,507 bytes, deb 201,348,416 bytes

## 0.1.12 - 2026-12-12

- The browser extension can take over downloads. A new switch in its options, off by default,
  offers each new browser download to Nazzel first. Nazzel only takes links it can fetch with
  the app running and the token accepted; only then does the browser cancel and erase its own
  copy, so its download list stays clean. If Nazzel is closed or will not take the link, the
  browser keeps downloading and a notification says why. The handover goes over the same
  loopback port and bearer token as before, so no web page can reach the app.
- Assets: Setup 196,682,847 bytes, portable 181,926,957 bytes, AppImage 240,232,507 bytes, deb 201,583,372 bytes

## 0.1.11 - 2026-12-12

- A new version now shows itself the moment the app opens, as a popup with the version, the
  download's state, and تحديث / لاحقًا. The first check runs about 2.5 seconds after launch
  instead of 20. It still downloads by itself, and still refuses to restart while a download
  is running. The Settings switch stays, on by default, for anyone who wants it off.
- The folder icon on a finished download opens the folder that holds it - with the file
  selected on Windows and macOS, the folder itself on Linux, where Electron's own call
  opens the wrong directory. When the file has been moved or deleted it opens the folder and
  says so, instead of doing nothing.
- The browser extension's options page can no longer paint a text selection over its
  controls, and Test connection is green rather than black, keeping its outline so it never
  looks like a second Save button.
- Assets: Setup 196,681,767 bytes, portable 181,932,427 bytes, AppImage 240,228,416 bytes, deb 201,580,656 bytes

## 0.1.10 - 2026-12-12

- A playlist gets the same quality choice a single video has: best, or a cap at 1080p,
  720p or 480p, plus audio only as MP3 or M4A at a chosen bitrate. The choice is one rule
  for the whole list, so every item is downloaded to it, not just the first.
- Removing a job that is downloading stops it and deletes what it had written. Removing a
  paused job now deletes its partial file too - before this, a paused download left a
  `.nzlpart` in the Downloads folder for good.
- Pause and resume were checked end to end: a paused download resumes from its offset and
  the finished file matches the source byte for byte.
- Assets: Setup 196,680,525 bytes, portable 181,926,596 bytes, AppImage 240,228,386 bytes, deb 201,348,400 bytes

## 0.1.9 - 2026-12-12

- YouTube and every other yt-dlp download now report live numbers. Before this they
  reported nothing at all: yt-dlp's `--print`, which the app uses to learn the saved
  filename, silently switches its progress line off, so the row sat there with no bytes,
  no percentage and no speed while an ordinary file download showed everything.
- Every running row shows how much is done out of the total, the percentage, the current
  speed and the time left, e.g. `116 MB / 220 MB · 53%`, `5.2 MB/s`, `20s left`.
- When there is no total to divide by, the bar moves and the row says the size is unknown,
  instead of showing a full-width bar stuck at zero.
- A finished download no longer records zero bytes, and a queue saved by 0.1.8 is repaired
  on load.
- The Settings button is a real cog. It used to be a circle with spokes, which read as a
  second sun next to the light/dark toggle.
- About carries the author's name and two links, GitHub and LinkedIn, which open in the
  real browser rather than inside the app.
- Assets: Setup 196,679,813 bytes, portable 181,908,211 bytes, AppImage 240,224,390 bytes, deb 201,575,544 bytes

## 0.1.8 - 2026-12-12

- The main window says a newer version exists, on its own: the version, the download's
  percentage, a **تحديث** button, and **لاحقًا** to hide it for this run. Before this the
  only place that mentioned an update was the Settings card.
- Nothing shows on the main window when there is no update - no "you are up to date" strip.
- It never restarts the app over a queued or running download; the banner says the update
  waits for the queue to clear.
- A finished job row no longer blanks the window when the job record has no subtitle field.
- Assets: Setup 196,680,095 bytes, portable 181,909,474 bytes, AppImage 240,224,310 bytes, deb 201,344,592 bytes

## 0.1.7 - 2026-12-12

- The Windows installer now creates a Nazzel shortcut on the desktop, every time, with the
  app's own icon. Before this the shortcut settings were not set at all and the installer
  was riding a builder default, which is why it did not always appear.
- The Start menu entry is named Nazzel too, and the app starts once the install finishes.
- Assets: Setup 196,678,426 bytes, portable 181,911,007 bytes, AppImage 240,224,295 bytes, deb 201,569,052 bytes

## 0.1.6 - 2026-12-12

- Audio only is a mode of its own: MP3 or M4A at a chosen bitrate (128/192/256/320 for
  MP3), or the original stream untouched when ffmpeg is missing. The old M4A/MP3 entries
  in the format list still work.
- Subtitles: the languages the video actually has, real tracks first and automatic
  captions in a separate group that says they are worse. Saved next to the media as
  `.srt`, or `.vtt` without ffmpeg.
- Playlists and channels: the count and the first 25 titles, the whole list as one explicit
  choice, per-item checkboxes for a subset, and the button counts what it will download.
  A watch link with `&list=` still downloads one video and offers the list behind a button.
- The no-HTML guarantee now covers every file a job produced, and a job that produces no
  file at all fails with an Arabic reason instead of reporting success.
- A finished job says what it did on its row: the audio format and bitrate, the subtitle
  language, and how many files a playlist produced.
- Tests: `tests/video-plan.test.mjs` covers link classification, the single-versus-playlist
  decision, item ranges, bitrate normalisation, subtitle parsing and playlist dumps.
- Assets: {{ASSETS_016}}

## 0.1.5 - 2026-12-12

- The app can check for a new version on its own and offer it, with a **Check now**
  button in Settings and a switch to turn the checking off. On by default.
- It refuses to restart while a download is queued or running, and says why.
- Update failures explain themselves in Arabic instead of failing silently.
- Assets: Setup 196,672,064 bytes, portable 181,902,663 bytes, AppImage 240,216,168 bytes, deb 201,561,152 bytes

## 0.1.4 - 2026-12-12

- Linux builds: an AppImage and a .deb, attached to the same release as the Windows exes,
  built from the same code by their own CI job. Windows never waits for them.
- The Linux packages carry Linux yt-dlp and ffmpeg, pinned and checksum-verified the same
  way as the Windows binaries, not the Windows files copied over.
- The extension folder and the path shown in Settings are the platform's own: on Linux the
  extension lands in the app data folder and the same Copy path button points at it.
- README has the install commands for both packages, including the `chmod +x` the AppImage
  needs before it will start.
- Assets: Setup 196,346,352 bytes, portable 181,591,541 bytes, AppImage 239,703,628 bytes, deb 201,110,256 bytes.

## 0.1.3 - 2026-12-12

- The installer now carries the browser extension. Settings shows the folder, a
  **Copy path** button, and the two steps, with buttons that ask Windows for the Edge
  or Chrome extensions page.
- The app listens for the extension on `127.0.0.1` only, with a token every request
  must carry; requests from a web page are refused.
- Settings has a **Browser extension** section: connection state, port, token with
  copy, and a new-token button.
- Build fix: the tool downloads are pinned to exact versions and checked against
  published checksums, with two sources for ffmpeg, so a flaky host cannot break a
  release and the same tag produces the same binaries. This is what stopped 0.1.2.
- Assets: Setup 196,346,254 bytes, portable 181,585,905 bytes.

## 0.1.2 - not released

A build of the bridge was attempted and failed in CI before anything was
published. Nothing was released under this number; 0.1.3 carries all of it.

## 0.1.2 draft notes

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
