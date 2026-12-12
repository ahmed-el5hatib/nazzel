// Headless entry point used by the crash/resume test.
import { HttpDownload } from '../src/main/engine/http-download.ts'

const [url, dir, connections = '4'] = process.argv.slice(2)
const download = new HttpDownload({
  url,
  destDir: dir,
  connections: Number(connections),
  onProgress: (p) => {
    if (process.stdout.writable) process.stdout.write(`PROGRESS ${p.downloaded}\n`)
  },
  onLog: (line) => {
    if (process.stdout.writable) process.stdout.write(`LOG ${line}\n`)
  }
})

download
  .run()
  .then((outcome) => {
    process.stdout.write(`DONE ${outcome.filePath}\n`)
    process.exit(0)
  })
  .catch((err) => {
    process.stdout.write(`ERR ${err.message}\n`)
    process.exit(1)
  })
