import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * The browser extension has to live somewhere the user can point a browser at,
 * which rules out app.asar. The installer carries it in resources/extension and
 * this copies it, once per version, to a stable folder in the app's data
 * directory so the path in the UI does not move when he updates or reinstalls.
 */

export interface MaterializeOptions {
  /** The copy that ships inside the app (resources/extension). */
  sourceDir: string
  /** Where the user will point the browser (userData/extension). */
  targetDir: string
  /** The app version; a change re-copies, the same version leaves it alone. */
  version: string
}

export interface ExtensionFolder {
  path: string
  exists: boolean
  files: number
  error: string | null
}

const MARKER = '.nazzel-version'

function countFiles(dir: string): number {
  let total = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === MARKER) continue
    if (entry.isDirectory()) total += countFiles(path.join(dir, entry.name))
    else total += 1
  }
  return total
}

function copyTree(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) copyTree(source, target)
    else fs.copyFileSync(source, target)
  }
}

export function materializeExtension(options: MaterializeOptions): ExtensionFolder {
  const { sourceDir, targetDir, version } = options

  try {
    if (!fs.existsSync(path.join(sourceDir, 'manifest.json'))) {
      return {
        path: targetDir,
        exists: false,
        files: 0,
        error: 'This build does not carry the extension folder'
      }
    }

    const marker = path.join(targetDir, MARKER)
    const current = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : ''
    const installed = fs.existsSync(path.join(targetDir, 'manifest.json'))

    if (current !== version || !installed) {
      fs.rmSync(targetDir, { recursive: true, force: true })
      copyTree(sourceDir, targetDir)
      fs.writeFileSync(marker, `${version}\n`, 'utf8')
    }

    return { path: targetDir, exists: true, files: countFiles(targetDir), error: null }
  } catch (err) {
    return {
      path: targetDir,
      exists: false,
      files: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
