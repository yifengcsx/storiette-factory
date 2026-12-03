import {
  GENERATION_EVENT_CHANNEL,
  IPC_CHANNELS,
  type IpcResult,
  type StorietteApi,
} from '@core/contracts/ipc'
import type { GenerationEvent } from '@core/contracts/types'

/**
 * `window.storiette` 的白名单桥（spec §6.2）。
 *
 * 只按契约表的 17 个常量建立方法；不暴露 `ipcRenderer`、任意通道或
 * 发送能力。工厂与 Electron 解耦，便于用假 bridge 断言方法清单。
 */

export interface PreloadBridge {
  invoke<T>(channel: string, ...args: unknown[]): Promise<IpcResult<T>>
  on(channel: string, listener: (event: unknown, payload: unknown) => void): void
  removeListener(channel: string, listener: (event: unknown, payload: unknown) => void): void
}

export function createStorietteApi(bridge: PreloadBridge): StorietteApi {
  const invoke =
    <T>(channel: string) =>
    (payload?: unknown): Promise<IpcResult<T>> =>
      payload === undefined ? bridge.invoke<T>(channel) : bridge.invoke<T>(channel, payload)

  return {
    generate: invoke(IPC_CHANNELS.generate),
    retryGeneration: invoke(IPC_CHANNELS.retryGeneration),
    retryIllustration: invoke(IPC_CHANNELS.retryIllustration),
    skipIllustration: invoke(IPC_CHANNELS.skipIllustration),
    cancelGeneration: invoke(IPC_CHANNELS.cancelGeneration),
    listStories: invoke(IPC_CHANNELS.listStories),
    loadStory: invoke(IPC_CHANNELS.loadStory),
    deleteStory: invoke(IPC_CHANNELS.deleteStory),
    getActiveGeneration: invoke(IPC_CHANNELS.getActiveGeneration),
    exportLibrary: invoke(IPC_CHANNELS.exportLibrary),
    importLibrary: invoke(IPC_CHANNELS.importLibrary),
    buildPrintDocument: invoke(IPC_CHANNELS.buildPrintDocument),
    runPrint: invoke(IPC_CHANNELS.runPrint),
    getSettings: invoke(IPC_CHANNELS.getSettings),
    updateSettings: invoke(IPC_CHANNELS.updateSettings),
    testTextConnection: invoke(IPC_CHANNELS.testTextConnection),
    testImageConnection: invoke(IPC_CHANNELS.testImageConnection),

    onGenerationEvent(listener: (event: GenerationEvent) => void): () => void {
      const wrapped = (_event: unknown, payload: unknown): void => {
        listener(payload as GenerationEvent)
      }
      bridge.on(GENERATION_EVENT_CHANNEL, wrapped)
      let subscribed = true
      return () => {
        if (!subscribed) {
          return
        }
        subscribed = false
        bridge.removeListener(GENERATION_EVENT_CHANNEL, wrapped)
      }
    },
  }
}
