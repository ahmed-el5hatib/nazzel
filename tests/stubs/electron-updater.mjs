// Stands in for electron-updater while the tests run outside Electron.
// The Updater is always handed its own backend in tests; this only keeps the
// import in updater.ts from failing to resolve.
import { EventEmitter } from 'node:events'

class StubAutoUpdater extends EventEmitter {
  checkForUpdates() {
    return new Promise(() => {})
  }

  quitAndInstall() {}
}

export const autoUpdater = new StubAutoUpdater()
