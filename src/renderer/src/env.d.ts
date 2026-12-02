import type { StorietteApi } from '@core/contracts/ipc'

/**
 * preload 在 26 号票装配后暴露的唯一入口；渲染层所有 IPC 只能经此 API。
 */
declare global {
  interface Window {
    storiette: StorietteApi
  }
}

export {}
