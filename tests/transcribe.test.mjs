import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canTranscribe,
  looksDegenerate,
  modelFile,
  modelUrl,
  transcriptPaths,
  wavArgs,
  whisperArgs,
  whisperArchiveName,
  whisperBinaryName,
  parseWhisperProgress,
  TRANSCRIBE_MODELS,
  isTranscribeModel
} from '../src/shared/transcribe.ts'

test('the wav ffmpeg produces is the one whisper accepts', () => {
  assert.deepEqual(wavArgs('/dl/lecture.mp4', '/tmp/a.wav'), [
    '-y', '-i', '/dl/lecture.mp4', '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', '/tmp/a.wav'
  ])
})

test('whisper is asked for both an srt and a text file, quietly', () => {
  const args = whisperArgs({ modelPath: '/m/ggml-base.bin', wavPath: '/tmp/a.wav', outBase: '/dl/lecture', language: 'ar' })
  assert.deepEqual(args, ['-m', '/m/ggml-base.bin', '-f', '/tmp/a.wav', '-osrt', '-otxt', '-of', '/dl/lecture', '-np', '-l', 'ar'])
})

test('no language means whisper decides', () => {
  const args = whisperArgs({ modelPath: 'm', wavPath: 'w', outBase: 'o', language: null })
  assert.equal(args[args.length - 1], 'auto')
  assert.equal(whisperArgs({ modelPath: 'm', wavPath: 'w', outBase: 'o', language: '  ' }).at(-1), 'auto')
})

test('the transcript lands beside the media, with the media name', () => {
  assert.deepEqual(transcriptPaths('/dl/Course 1/lecture-3.mp4'), {
    srt: '/dl/Course 1/lecture-3.srt',
    txt: '/dl/Course 1/lecture-3.txt',
    base: '/dl/Course 1/lecture-3'
  })
  assert.equal(transcriptPaths('/dl/a.b.c.mkv').srt, '/dl/a.b.c.srt')
})

test('only media can be transcribed', () => {
  assert.equal(canTranscribe('a.mp4'), true)
  assert.equal(canTranscribe('a.MP3'), true)
  assert.equal(canTranscribe('a.pdf'), false)
  assert.equal(canTranscribe('no-extension'), false)
})

test('the model files and their urls', () => {
  assert.equal(modelFile('base'), 'ggml-base.bin')
  assert.ok(modelUrl('small').endsWith('/ggml-small.bin'))
  assert.ok(modelUrl('small').startsWith('https://'))
  assert.equal(isTranscribeModel('base'), true)
  assert.equal(isTranscribeModel('medium'), false)
  assert.deepEqual(TRANSCRIBE_MODELS.map((m) => m.id), ['tiny', 'base', 'small'])
})

test('the right archive and binary per platform', () => {
  assert.equal(whisperArchiveName('win32', 'x64'), 'whisper-bin-x64.zip')
  assert.equal(whisperArchiveName('linux', 'x64'), 'whisper-bin-ubuntu-x64.tar.gz')
  assert.equal(whisperArchiveName('linux', 'arm64'), 'whisper-bin-ubuntu-arm64.tar.gz')
  assert.throws(() => whisperArchiveName('darwin', 'arm64'))
  assert.equal(whisperBinaryName('win32'), 'whisper-cli.exe')
  assert.equal(whisperBinaryName('linux'), 'whisper-cli')
})

test('a transcript that loops on one phrase is called out, not saved as is', () => {
  const looped = Array.from({ length: 12 }, () => 'فلا حمثت الانفاظيني').join('\n')
  assert.equal(looksDegenerate(looped), true)

  const real = [
    'And so, my fellow Americans, ask not what your country can do for you',
    'ask what you can do for your country.',
    'My fellow citizens of the world, ask not what America will do for you,',
    'but what together we can do for the freedom of man.',
    'Finally, whether you are citizens of America or citizens of the world,',
    'ask of us here the same high standards of strength and sacrifice which we ask of you.'
  ].join('\n')
  assert.equal(looksDegenerate(real), false)

  // Short files are never judged: five lines is not enough evidence of a loop.
  assert.equal(looksDegenerate('a\nb\nc\nd\ne'), false)
  // One repeated line among real ones is a refrain, not a failure.
  const refrain = ['intro line', 'verse one', 'chorus', 'verse two', 'chorus', 'verse three', 'outro'].join('\n')
  assert.equal(looksDegenerate(refrain), false)
})

test('the build archive keeps the tool and its libraries, not the test binaries', async () => {
  const { whisperEntryFilter } = await import('../src/main/engine/install-tools.ts')
  const windows = whisperEntryFilter('win32')
  assert.equal(windows('Release/whisper-cli.exe'), true)
  assert.equal(windows('Release/ggml-base.dll'), true)
  assert.equal(windows('Release/ggml-cpu-haswell.dll'), true)
  assert.equal(windows('Release/bench.exe'), false)
  assert.equal(windows('Release/wchess.exe'), false)

  const linux = whisperEntryFilter('linux')
  assert.equal(linux('whisper-bin-ubuntu-x64/whisper-cli'), true)
  assert.equal(linux('whisper-bin-ubuntu-x64/libwhisper.so.1.9.6'), true)
  assert.equal(linux('whisper-bin-ubuntu-x64/libggml-cpu-zen4.so'), true)
  assert.equal(linux('whisper-bin-ubuntu-x64/libwhisper.so'), true)
  assert.equal(linux('whisper-bin-ubuntu-x64/test-whisper-buffer-loader'), false)
  assert.equal(linux('whisper-bin-ubuntu-x64/whisper-bench'), false)
})

test('whisper progress lines become a percentage, and anything else is ignored', () => {
  assert.equal(parseWhisperProgress('whisper_print_progress_callback: progress =   7%'), 7)
  assert.equal(parseWhisperProgress('progress = 100%'), 100)
  assert.equal(parseWhisperProgress('progress = 0%'), 0)
  assert.equal(parseWhisperProgress('progress = 143%'), 100, 'never past the end')
  assert.equal(parseWhisperProgress('whisper_full_with_state: failed'), null)
  assert.equal(parseWhisperProgress(''), null)
})
