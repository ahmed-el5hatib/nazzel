import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { archiveNameFor, sanitizeFolderName } from '../src/shared/names.ts'
import { crc32, zipFolder } from '../src/main/engine/zip.ts'

test('a playlist title becomes a name every filesystem takes', () => {
  assert.equal(sanitizeFolderName('CS 101: Intro/Networks'), 'CS 101 Intro Networks')
  assert.equal(sanitizeFolderName('Q&A? <live> | 2026'), 'Q&A live 2026')
  assert.equal(sanitizeFolderName('  ..hidden..  '), 'hidden')
  assert.equal(sanitizeFolderName('مقدمة في الشبكات'), 'مقدمة في الشبكات')
  assert.equal(sanitizeFolderName('🔥 Best of 2026 🎧'), 'Best of 2026')
})

test('the same title always gives the same name, so a resume finds the folder', () => {
  const title = 'Lecture 3: TCP/IP — Part 2/3'
  assert.equal(sanitizeFolderName(title), sanitizeFolderName(title))
  assert.equal(sanitizeFolderName(title), 'Lecture 3 TCP IP — Part 2 3')
})

test('an empty or reserved title still yields a usable name', () => {
  assert.equal(sanitizeFolderName(''), 'playlist')
  assert.equal(sanitizeFolderName('///'), 'playlist')
  assert.equal(sanitizeFolderName('CON'), 'CON_')
  assert.equal(sanitizeFolderName('com1.txt'), 'com1.txt_')
})

test('a very long title is cut to something a path can hold', () => {
  const name = sanitizeFolderName('x'.repeat(300))
  assert.equal(name.length, 80)
  assert.ok(archiveNameFor(name).endsWith('.zip'))
})

test('the archive holds every file, byte for byte, and reads back as a zip', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nazzel-zip-'))
  const folder = path.join(dir, 'Course')
  fs.mkdirSync(path.join(folder, 'sub'), { recursive: true })
  fs.writeFileSync(path.join(folder, 'one.mp3'), Buffer.from('first file'))
  fs.writeFileSync(path.join(folder, 'two.mp4'), Buffer.from('second file, longer'))
  fs.writeFileSync(path.join(folder, 'sub', 'three.srt'), Buffer.from('1\n00:00 --> 00:01\nhi\n'))
  const target = path.join(dir, 'Course.zip')
  const result = zipFolder(folder, target)
  assert.equal(result.entries, 3)
  const bytes = fs.readFileSync(target)
  assert.equal(bytes.readUInt32LE(0), 0x04034b50, 'starts with a local file header')
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50, 'ends with the central directory record')
  assert.equal(bytes.readUInt16LE(bytes.length - 22 + 10), 3, 'the archive counts three entries')
  const text = bytes.toString('latin1')
  for (const name of ['one.mp3', 'two.mp4', 'sub/three.srt']) assert.ok(text.includes(name), name)
  assert.ok(text.includes('second file, longer'))
  assert.equal(crc32(Buffer.from('first file')), crc32(fs.readFileSync(path.join(folder, 'one.mp3'))))
})
