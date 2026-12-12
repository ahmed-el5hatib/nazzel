import type { NazzelApi } from '../../preload/index'

declare global {
  interface Window {
    nazzel: NazzelApi
  }
}

export {}
