import test from 'node:test'
import assert from 'node:assert/strict'
import { portableDataDir, PORTABLE_DATA_FOLDER } from '../src/shared/portable.ts'

test('a portable run keeps its data beside the exe', () => {
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: 'E:\\Nazzel' }), `E:\\Nazzel\\${PORTABLE_DATA_FOLDER}`)
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: '/media/usb/nazzel' }), `/media/usb/nazzel/${PORTABLE_DATA_FOLDER}`)
})

test('a trailing separator does not double up', () => {
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: 'E:\\Nazzel\\' }), `E:\\Nazzel\\${PORTABLE_DATA_FOLDER}`)
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: '/media/usb/nazzel/' }), `/media/usb/nazzel/${PORTABLE_DATA_FOLDER}`)
})

test('an installed build keeps the normal per-user folder', () => {
  assert.equal(portableDataDir({}), null)
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: '' }), null)
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: '   ' }), null)
  assert.equal(portableDataDir({ PORTABLE_EXECUTABLE_DIR: '\\\\' }), null)
})
