import test from 'node:test'
import assert from 'node:assert/strict'
import { lectureFolder, lecturePreset, pickLectureSubtitles, LECTURE_FOLDER_FALLBACK } from '../src/shared/lecture.ts'

test('a course name becomes a folder that Windows accepts', () => {
  assert.equal(lectureFolder('مقدمة في الشبكات'), 'مقدمة في الشبكات')
  assert.equal(lectureFolder('CS 101: Intro/Networks'), 'CS 101 Intro Networks')
  assert.equal(lectureFolder('  week 3.  '), 'week 3')
  assert.equal(lectureFolder(''), LECTURE_FOLDER_FALLBACK)
  assert.equal(lectureFolder('///'), LECTURE_FOLDER_FALLBACK)
  assert.equal(lectureFolder('CON'), 'CON_')
  assert.equal(lectureFolder('a'.repeat(200)).length, 80)
})

test('arabic subtitles win, then english, and auto only when there is nothing real', () => {
  assert.deepEqual(pickLectureSubtitles(['en', 'ar']), { langs: ['ar', 'en'], includeAuto: false })
  assert.deepEqual(pickLectureSubtitles(['ar']), { langs: ['ar'], includeAuto: false })
  assert.deepEqual(pickLectureSubtitles(['fr', 'en']), { langs: ['en'], includeAuto: false })
  assert.deepEqual(pickLectureSubtitles(['ar-auto', 'en-auto']), { langs: ['ar', 'en'], includeAuto: true })
  assert.deepEqual(pickLectureSubtitles(['fr']), { langs: null, includeAuto: false })
  assert.deepEqual(pickLectureSubtitles([]), { langs: null, includeAuto: false })
  assert.deepEqual(pickLectureSubtitles(['ar-auto', 'en']), { langs: ['en'], includeAuto: false })
})

test('the preset is 1080p, a folder, subtitles and a transcript', () => {
  const preset = lecturePreset({ course: 'Networks', subtitleCodes: ['ar', 'en'] })
  assert.equal(preset.folder, 'Networks')
  assert.match(preset.selector, /height<=1080/)
  assert.match(preset.selector, /\/best$/)
  assert.deepEqual(preset.subtitleLangs, ['ar', 'en'])
  assert.equal(preset.transcribe, true)
  assert.equal(lecturePreset({ course: '', subtitleCodes: [] }).folder, LECTURE_FOLDER_FALLBACK)
})
