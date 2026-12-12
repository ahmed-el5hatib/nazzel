import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUDIO_BITRATES,
  audioArgs,
  audioFormatsFor,
  audioSelector,
  buildItemSpec,
  clampIndexes,
  classifyUrl,
  normalizeAudioChoice,
  normalizeSubtitleChoice,
  PLAYLIST_QUALITIES,
  qualityLabel,
  qualitySelector,
  parseItemSpec,
  parsePlaylistDump,
  parseSubtitleTracks,
  planArgs,
  subtitleArgs
} from '../src/shared/video-plan.ts'

/* --------------------------------------------------------------- the link */

test('a watch link is one video', () => {
  const shape = classifyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(shape.container, 'video')
  assert.equal(shape.videoId, 'dQw4w9WgXcQ')
  assert.equal(shape.hasList, false)
  assert.equal(shape.isVideoPage, true)
})

test('a watch link that carries a list is still one video, with the list offered separately', () => {
  const shape = classifyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&index=4')
  assert.equal(shape.container, 'video')
  assert.equal(shape.videoId, 'dQw4w9WgXcQ')
  assert.equal(shape.listId, 'PL123')
  assert.equal(shape.hasList, true)
})

test('a playlist link is a playlist, not a video', () => {
  const shape = classifyUrl('https://www.youtube.com/playlist?list=PL123')
  assert.equal(shape.container, 'playlist')
  assert.equal(shape.videoId, null)
  assert.equal(shape.listId, 'PL123')
})

test('a watch link with only a list id is a playlist', () => {
  const shape = classifyUrl('https://www.youtube.com/watch?list=PL123')
  assert.equal(shape.container, 'playlist')
})

test('short, live, embed and youtu.be links are videos', () => {
  for (const url of [
    'https://www.youtube.com/shorts/abc123',
    'https://www.youtube.com/live/abc123',
    'https://www.youtube.com/embed/abc123',
    'https://youtu.be/abc123'
  ]) {
    assert.equal(classifyUrl(url).container, 'video', url)
  }
})

test('channel links are channels', () => {
  for (const url of [
    'https://www.youtube.com/@someone',
    'https://www.youtube.com/@someone/videos',
    'https://www.youtube.com/channel/UC123',
    'https://www.youtube.com/c/Someone',
    'https://www.youtube.com/user/someone',
    'https://m.youtube.com/@someone'
  ]) {
    assert.equal(classifyUrl(url).container, 'channel', url)
  }
})

test('other video hosts stay video pages, ordinary files do not', () => {
  assert.equal(classifyUrl('https://vimeo.com/123456789').isVideoPage, true)
  assert.equal(classifyUrl('https://example.com/file.zip').isVideoPage, false)
  assert.equal(classifyUrl('https://example.com/file.zip').container, 'other')
  assert.equal(classifyUrl('not a url').isVideoPage, false)
})

/* ------------------------------------------------------- playlist scope */

test('a single video never expands, even when the link had a list id', () => {
  const shape = classifyUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123')
  assert.equal(shape.hasList, true, 'the list is known about')
  const args = planArgs({ scope: 'single' })
  assert.ok(args.includes('--no-playlist'), 'the downloader is told not to expand')
  assert.ok(!args.includes('--yes-playlist'))
  assert.ok(!args.includes('--playlist-items'))
})

test('a playlist is only a playlist because the plan says so', () => {
  const args = planArgs({ scope: 'playlist' })
  assert.ok(args.includes('--yes-playlist'))
  assert.ok(!args.includes('--no-playlist'))
  assert.ok(!args.includes('--playlist-items'), 'the whole list means no item filter')
})

test('a chosen subset becomes one --playlist-items argument', () => {
  const args = planArgs({ scope: 'playlist', items: [1, 2, 3, 5] })
  assert.ok(args.includes('--yes-playlist'))
  const at = args.indexOf('--playlist-items')
  assert.ok(at > -1)
  assert.equal(args[at + 1], '1-3,5')
  assert.equal(args.filter((value) => value === '--playlist-items').length, 1)
})

test('item specs collapse ranges, sort, dedupe and drop nonsense', () => {
  assert.equal(buildItemSpec([3, 1, 2, 7]), '1-3,7')
  assert.equal(buildItemSpec([1, 3, 5]), '1,3,5')
  assert.equal(buildItemSpec([5, 5, 5]), '5')
  assert.equal(buildItemSpec([]), null)
  assert.equal(buildItemSpec([0, -2, 1.5]), null)
  assert.equal(buildItemSpec([2, 0, 1]), '1-2')
})

test('an item spec reads back to the same positions', () => {
  assert.deepEqual(parseItemSpec('1-3,5'), [1, 2, 3, 5])
  assert.deepEqual(parseItemSpec('4'), [4])
  assert.deepEqual(parseItemSpec(''), [])
  assert.deepEqual(parseItemSpec('3-1'), [])
  assert.deepEqual(parseItemSpec('1-3,3-4'), [1, 2, 3, 4])
})

test('positions beyond the list are dropped, not passed to yt-dlp', () => {
  assert.deepEqual(clampIndexes([1, 2, 9], 5), [1, 2])
  assert.deepEqual(clampIndexes([1, 2], null), [1, 2])
  assert.deepEqual(clampIndexes([], 5), [])
})

/* --------------------------------------------------------------- audio */

test('mp3 is a real format with a real bitrate', () => {
  const args = audioArgs({ format: 'mp3', bitrateKbps: 192 })
  assert.deepEqual(args, ['--extract-audio', '--audio-format', 'mp3', '--audio-quality', '192K'])
})

test('m4a carries its own bitrate', () => {
  const args = audioArgs({ format: 'm4a', bitrateKbps: 256 })
  assert.deepEqual(args, ['--extract-audio', '--audio-format', 'm4a', '--audio-quality', '256K'])
})

test('a bitrate that is not offered falls back instead of reaching yt-dlp', () => {
  const args = audioArgs({ format: 'mp3', bitrateKbps: 999 })
  assert.equal(args[args.length - 1], '192K')
  assert.ok(AUDIO_BITRATES.mp3.includes(192))
})

test('the original stream is offered when ffmpeg is missing, and never re-encodes', () => {
  assert.deepEqual(audioFormatsFor(false), ['native'])
  assert.deepEqual(audioArgs({ format: 'native', bitrateKbps: 0 }), [])
  assert.equal(audioSelector({ format: 'native', bitrateKbps: 0 }), 'bestaudio[ext=m4a]/bestaudio')
  assert.equal(audioSelector({ format: 'mp3', bitrateKbps: 192 }), 'bestaudio/best')
})

test('an audio choice that ffmpeg cannot honour is downgraded, not faked', () => {
  const choice = normalizeAudioChoice({ format: 'mp3', bitrateKbps: 320 }, false)
  assert.deepEqual(choice, { format: 'native', bitrateKbps: 0 })
  const withFfmpeg = normalizeAudioChoice({ format: 'mp3', bitrateKbps: 320 }, true)
  assert.deepEqual(withFfmpeg, { format: 'mp3', bitrateKbps: 320 })
  assert.equal(normalizeAudioChoice(null), null)
})

/* ------------------------------------------------------------ subtitles */

const INFO = {
  subtitles: {
    ar: [{ name: 'العربية', ext: 'vtt' }],
    en: [{ name: 'English', ext: 'vtt' }],
    live_chat: [{ name: 'Live chat', ext: 'json' }]
  },
  automatic_captions: {
    en: [{ name: 'English (auto-generated)' }],
    de: [{ name: 'Deutsch (auto-generated)' }],
    ar: [{ name: 'العربية (auto-generated)' }],
    fr: []
  }
}

test('real subtitle tracks come first, and a language with a real track is not also offered as automatic', () => {
  const tracks = parseSubtitleTracks(INFO)
  const codes = tracks.map((track) => `${track.code}${track.auto ? ':auto' : ''}`)
  assert.deepEqual(codes, ['ar', 'en', 'de:auto'])
  assert.equal(tracks.find((track) => track.code === 'ar')?.name, 'العربية')
})

test('live chat and empty caption lists are not subtitle choices', () => {
  const codes = parseSubtitleTracks(INFO).map((track) => track.code)
  assert.ok(!codes.includes('live_chat'))
  assert.ok(!codes.includes('fr'))
  assert.deepEqual(parseSubtitleTracks(null), [])
})

test('no subtitle choice means no subtitle arguments at all', () => {
  assert.deepEqual(subtitleArgs(null, true), [])
  assert.deepEqual(subtitleArgs({ langs: [], includeAuto: false }, true), [])
})

test('a chosen language writes a subtitle file beside the media', () => {
  const args = subtitleArgs({ langs: ['ar'], includeAuto: false }, true)
  assert.ok(args.includes('--write-subs'))
  assert.equal(args[args.indexOf('--sub-langs') + 1], 'ar')
  assert.ok(!args.includes('--write-auto-subs'))
  assert.equal(args[args.indexOf('--sub-format') + 1], 'srt')
  assert.ok(args.includes('--convert-subs'))
})

test('automatic captions are a separate opt-in', () => {
  const args = subtitleArgs({ langs: ['de'], includeAuto: true }, true)
  assert.ok(args.includes('--write-auto-subs'))
  assert.equal(args[args.indexOf('--sub-langs') + 1], 'de')
})

test('without ffmpeg nothing is asked to be converted', () => {
  const args = subtitleArgs({ langs: ['ar'], includeAuto: false }, false)
  assert.ok(!args.includes('--convert-subs'))
  assert.ok(!args.includes('srt'))
  assert.equal(args[args.indexOf('--sub-format') + 1], 'vtt/best')
})

test('a language the video does not have is dropped', () => {
  const tracks = parseSubtitleTracks(INFO)
  assert.equal(normalizeSubtitleChoice({ langs: ['xx'] }, tracks), null)
  assert.deepEqual(normalizeSubtitleChoice({ langs: ['ar', 'ar', 'en'] }, tracks), {
    langs: ['ar', 'en'],
    includeAuto: false
  })
  assert.equal(normalizeSubtitleChoice({ langs: [] }, tracks), null)
})

/* ------------------------------------------------------------- playlist */

const DUMP = {
  _type: 'playlist',
  title: 'Five clips',
  uploader: 'Someone',
  playlist_count: 5,
  entries: [
    { id: 'a', title: 'One', duration: 61 },
    { id: 'b', title: 'Two', duration: 62 },
    { id: 'c', title: 'Three', duration: 63 }
  ]
}

test('the count comes from the list itself, not from what was previewed', () => {
  const summary = parsePlaylistDump(DUMP)
  assert.equal(summary.count, 5)
  assert.equal(summary.countExact, true)
  assert.equal(summary.truncated, true)
  assert.equal(summary.entries.length, 3)
  assert.deepEqual(
    summary.entries.map((entry) => entry.index),
    [1, 2, 3]
  )
  assert.equal(summary.entries[0].title, 'One')
})

test('a list that reports no total is honest about it', () => {
  const summary = parsePlaylistDump({ title: 'X', entries: [{ id: 'a', title: 'One' }] })
  assert.equal(summary.count, 1)
  assert.equal(summary.countExact, false)
  assert.equal(summary.truncated, false)
})

test('the preview is capped without losing the real count', () => {
  const summary = parsePlaylistDump(DUMP, 2)
  assert.equal(summary.entries.length, 2)
  assert.equal(summary.count, 5)
  assert.equal(summary.truncated, true)
})

test('a playlist with no entries parses to an empty preview', () => {
  const summary = parsePlaylistDump({ title: 'Empty', entries: [] })
  assert.deepEqual(summary.entries, [])
  assert.equal(summary.count, 0)
})

/* -------------------------------------------------------- the whole plan */

test('audio and subtitles ride along with the scope decision', () => {
  const args = planArgs(
    {
      scope: 'single',
      audio: { format: 'mp3', bitrateKbps: 128 },
      subtitles: { langs: ['ar'], includeAuto: false }
    },
    true
  )
  assert.ok(args.includes('--no-playlist'))
  assert.ok(args.includes('--extract-audio'))
  assert.equal(args[args.indexOf('--audio-quality') + 1], '128K')
  assert.equal(args[args.indexOf('--sub-langs') + 1], 'ar')
})

test('a playlist plan with a subset keeps both decisions independent', () => {
  const args = planArgs({ scope: 'playlist', items: [2, 3], audio: { format: 'm4a', bitrateKbps: 128 } }, true)
  assert.ok(args.includes('--yes-playlist'))
  assert.equal(args[args.indexOf('--playlist-items') + 1], '2-3')
  assert.equal(args[args.indexOf('--audio-format') + 1], 'm4a')
})

test('playlist quality caps become one -f expression for every item', () => {
  assert.equal(qualitySelector('best'), 'bestvideo*+bestaudio/best')
  assert.equal(qualitySelector('1080'), 'bestvideo[height<=1080]+bestaudio/best[height<=1080]')
  assert.equal(qualitySelector('720'), 'bestvideo[height<=720]+bestaudio/best[height<=720]')
  assert.equal(qualitySelector('480'), 'bestvideo[height<=480]+bestaudio/best[height<=480]')
  assert.deepEqual(PLAYLIST_QUALITIES, ['best', '1080', '720', '480'])
  assert.equal(qualityLabel('best'), 'أفضل جودة')
  assert.equal(qualityLabel('720'), 'حتى 720p')
})
