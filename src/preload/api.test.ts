import { describe, expect, it, vi } from 'vitest'
import {
  GENERATION_EVENT_CHANNEL,
  IPC_CHANNELS,
  STORIETTE_API_METHODS,
  type IpcResult,
} from '@core/contracts/ipc'
import type { GenerationEvent } from '@core/contracts/types'
import { createStorietteApi, type PreloadBridge } from './api'

function makeBridge() {
  const invoke = vi.fn<(channel: string, ...args: unknown[]) => Promise<IpcResult<unknown>>>(
    async () => ({ ok: true, data: undefined }),
  )
  const on =
    vi.fn<(channel: string, listener: (event: unknown, payload: unknown) => void) => void>()
  const removeListener =
    vi.fn<(channel: string, listener: (event: unknown, payload: unknown) => void) => void>()
  const bridge: PreloadBridge = {
    invoke: invoke as unknown as PreloadBridge['invoke'],
    on,
    removeListener,
  }
  return { bridge, invoke, on, removeListener }
}

const EVENT: GenerationEvent = { type: 'cancelled', generationId: 'gen-1' }

describe('window.storiette 白名单桥', () => {
  it('恰好暴露 17 个 invoke 方法 + onGenerationEvent，没有 ipcRenderer 等额外键', () => {
    const api = createStorietteApi(makeBridge().bridge)

    expect(Object.keys(api).sort()).toEqual([...STORIETTE_API_METHODS].sort())
    expect(Object.keys(api)).toHaveLength(18)
    expect(api).not.toHaveProperty('ipcRenderer')
    expect(api).not.toHaveProperty('invoke')
    expect(api).not.toHaveProperty('send')
  })

  it('每个方法只调用对应通道并把 IpcResult 原样返回', async () => {
    const { bridge, invoke } = makeBridge()
    const api = createStorietteApi(bridge)

    const cases: Array<{
      name: Exclude<(typeof STORIETTE_API_METHODS)[number], 'onGenerationEvent'>
      channel: string
      payload?: unknown
    }> = [
      { name: 'generate', channel: IPC_CHANNELS.generate, payload: { ageBand: '6-7' } },
      {
        name: 'retryGeneration',
        channel: IPC_CHANNELS.retryGeneration,
        payload: { generationId: 'g' },
      },
      { name: 'retryIllustration', channel: IPC_CHANNELS.retryIllustration, payload: {} },
      { name: 'skipIllustration', channel: IPC_CHANNELS.skipIllustration, payload: {} },
      { name: 'cancelGeneration', channel: IPC_CHANNELS.cancelGeneration, payload: {} },
      { name: 'listStories', channel: IPC_CHANNELS.listStories, payload: {} },
      { name: 'loadStory', channel: IPC_CHANNELS.loadStory, payload: { storyId: 's' } },
      { name: 'deleteStory', channel: IPC_CHANNELS.deleteStory, payload: { storyId: 's' } },
      { name: 'getActiveGeneration', channel: IPC_CHANNELS.getActiveGeneration },
      { name: 'exportLibrary', channel: IPC_CHANNELS.exportLibrary },
      { name: 'importLibrary', channel: IPC_CHANNELS.importLibrary },
      {
        name: 'buildPrintDocument',
        channel: IPC_CHANNELS.buildPrintDocument,
        payload: { storyId: 's', includePinyin: true },
      },
      { name: 'runPrint', channel: IPC_CHANNELS.runPrint, payload: { mode: 'pdf' } },
      { name: 'getSettings', channel: IPC_CHANNELS.getSettings },
      { name: 'updateSettings', channel: IPC_CHANNELS.updateSettings, payload: {} },
      { name: 'testTextConnection', channel: IPC_CHANNELS.testTextConnection },
      {
        name: 'testImageConnection',
        channel: IPC_CHANNELS.testImageConnection,
        payload: { acknowledgeCost: true },
      },
    ]

    for (const testCase of cases) {
      const method = api[testCase.name] as (...args: unknown[]) => Promise<IpcResult<unknown>>
      const result = await (testCase.payload === undefined ? method() : method(testCase.payload))
      expect(result).toEqual({ ok: true, data: undefined })
    }

    expect(invoke.mock.calls.map(([channel]) => channel)).toEqual(
      cases.map((testCase) => testCase.channel),
    )
  })

  it('onGenerationEvent 订阅唯一事件通道，并只把事件载荷交给回调', () => {
    const { bridge, on } = makeBridge()
    const api = createStorietteApi(bridge)
    const listener = vi.fn()

    api.onGenerationEvent(listener)

    expect(on).toHaveBeenCalledTimes(1)
    const [channel, wrapped] = on.mock.calls[0] as [
      string,
      (event: unknown, payload: unknown) => void,
    ]
    expect(channel).toBe(GENERATION_EVENT_CHANNEL)

    wrapped('electron-event', EVENT)
    expect(listener).toHaveBeenCalledWith(EVENT)
  })

  it('onGenerationEvent 返回退订函数：移除同一个包装监听且可重复调用', () => {
    const { bridge, on, removeListener } = makeBridge()
    const api = createStorietteApi(bridge)

    const detach = api.onGenerationEvent(vi.fn())
    const [, wrapped] = on.mock.calls[0] as [string, unknown]

    detach()
    detach()

    expect(removeListener).toHaveBeenCalledTimes(1)
    expect(removeListener).toHaveBeenCalledWith(GENERATION_EVENT_CHANNEL, wrapped)
  })
})
