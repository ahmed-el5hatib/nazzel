import test from 'node:test'
import assert from 'node:assert/strict'
import { isVideoUrl } from '../src/shared/video-hosts.ts'

test('every form of a YouTube link counts as a video page', () => {
  const urls = [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://youtube.com/watch?v=dQw4w9WgXcQ',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/shorts/abc123',
    'https://www.youtube.com/live/abc123',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123&si=tracking',
    'https://www.youtube.com/playlist?list=PL123',
    'https://youtu.be/dQw4w9WgXcQ?si=abc',
    'https://vimeo.com/123456789',
    'https://www.tiktok.com/@someone/video/123'
  ]
  for (const url of urls) assert.equal(isVideoUrl(url), true, url)
})

test('ordinary file links are not treated as video pages', () => {
  const urls = [
    'https://example.com/file.zip',
    'https://raw.githubusercontent.com/torvalds/linux/master/README',
    'https://download.thinkbroadband.com/200MB.zip',
    'https://notyoutube.com/watch?v=x',
    'https://youtube.com.evil.example/file.bin',
    'not a url'
  ]
  for (const url of urls) assert.equal(isVideoUrl(url), false, url)
})
