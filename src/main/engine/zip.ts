/**
 * A plain ZIP writer for one job's folder.
 *
 * The files in it are video and audio: already compressed, so the archive
 * stores them as they are rather than spending minutes squeezing nothing out of
 * them. Storing means the format is small enough to write here without pulling
 * in a dependency, and any unzip tool on any platform reads it.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_CENTRAL = 0x06054b50
/** Bit 11: the name is UTF-8, which matters for Arabic and accented titles. */
const FLAG_UTF8 = 0x0800

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let value = i
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[i] = value
  }
  return table
})()

export function crc32(buffer: Buffer): number {
  let crc = -1
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[i]) & 0xff]
  }
  return (crc ^ -1) >>> 0
}

/** DOS time and date, which is what a ZIP header carries. */
function dosStamp(date: Date): { time: number; date: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, date: day }
}

/** Every file under a folder, deepest last, as paths relative to it. */
function walk(folder: string, prefix = ''): Array<{ relative: string; absolute: string }> {
  const out: Array<{ relative: string; absolute: string }> = []
  const entries = fs.readdirSync(path.join(folder, prefix), { withFileTypes: true })
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    const absolute = path.join(folder, relative)
    if (entry.isDirectory()) {
      out.push(...walk(folder, relative))
    } else if (entry.isFile()) {
      out.push({ relative, absolute })
    }
  }
  return out
}

export interface ZipResult {
  entries: number
  bytes: number
}

/**
 * Write every file under `folder` into `target` as one archive, stored not
 * compressed. Throws if the archive cannot be written; the caller decides what
 * to do about the folder afterwards.
 */
export function zipFolder(folder: string, target: string): ZipResult {
  const files = walk(folder)
  const stamp = dosStamp(new Date())
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  for (const file of files) {
    const data = fs.readFileSync(file.absolute)
    const name = Buffer.from(file.relative, 'utf8')
    const crc = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(LOCAL_HEADER, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(FLAG_UTF8, 6)
    local.writeUInt16LE(0, 8) // stored
    local.writeUInt16LE(stamp.time, 10)
    local.writeUInt16LE(stamp.date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(CENTRAL_HEADER, 0)
    entry.writeUInt16LE(20, 4) // made by
    entry.writeUInt16LE(20, 6) // needed
    entry.writeUInt16LE(FLAG_UTF8, 8)
    entry.writeUInt16LE(0, 10)
    entry.writeUInt16LE(stamp.time, 12)
    entry.writeUInt16LE(stamp.date, 14)
    entry.writeUInt32LE(crc, 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt16LE(0, 30) // extra
    entry.writeUInt16LE(0, 32) // comment
    entry.writeUInt16LE(0, 34) // disk
    entry.writeUInt16LE(0, 36) // internal attrs
    entry.writeUInt32LE(0, 38) // external attrs
    entry.writeUInt32LE(offset, 42)

    parts.push(local, name, data)
    central.push(entry, name)
    offset += local.length + name.length + data.length
  }

  const centralBuffer = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(END_OF_CENTRAL, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralBuffer.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)

  fs.writeFileSync(target, Buffer.concat([...parts, centralBuffer, end]))
  return { entries: files.length, bytes: fs.statSync(target).size }
}
