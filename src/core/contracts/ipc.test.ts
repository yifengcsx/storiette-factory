import { describe, expect, it } from 'vitest'
import { GENERATION_EVENT_CHANNEL, IPC_CHANNELS, STORIETTE_API_METHODS } from './ipc'

/** spec §6.2 通道表的独立快照。 */
const SPEC_INVOKE_CHANNELS = [
  'story:generate',
  'story:retry-generation',
  'story:retry-illustration',
  'story:skip-illustration',
  'story:cancel-generation',
  'story:list',
  'story:load',
  'story:delete',
  'story:get-active-generation',
  'library:export',
  'library:import',
  'story:build-print-document',
  'print:run',
  'settings:get',
  'settings:update',
  'settings:test-text',
  'settings:test-image',
]

/** spec §6.2 preload 暴露的 17 个方法（11 号票 deleteStory、13 号票 getActiveGeneration）。 */
const SPEC_API_METHODS = [
  'generate',
  'retryGeneration',
  'retryIllustration',
  'skipIllustration',
  'cancelGeneration',
  'listStories',
  'loadStory',
  'deleteStory',
  'getActiveGeneration',
  'exportLibrary',
  'importLibrary',
  'buildPrintDocument',
  'runPrint',
  'getSettings',
  'updateSettings',
  'testTextConnection',
  'testImageConnection',
  'onGenerationEvent',
]

describe('IPC 通道契约', () => {
  it('恰好 17 个 invoke 通道且与 spec §6.2 一一对应', () => {
    expect(Object.values(IPC_CHANNELS).sort()).toEqual([...SPEC_INVOKE_CHANNELS].sort())
    expect(Object.keys(IPC_CHANNELS)).toHaveLength(17)
  })

  it('通道名唯一', () => {
    expect(new Set(Object.values(IPC_CHANNELS)).size).toBe(17)
  })

  it('main→renderer 只有 story:generation-event 一个事件通道', () => {
    expect(GENERATION_EVENT_CHANNEL).toBe('story:generation-event')
    expect(Object.values(IPC_CHANNELS)).not.toContain(GENERATION_EVENT_CHANNEL)
  })
})

describe('window.storiette 契约', () => {
  it('恰好 17 个 invoke 方法 + onGenerationEvent', () => {
    expect(STORIETTE_API_METHODS).toHaveLength(18)
    expect(new Set(STORIETTE_API_METHODS).size).toBe(18)
    expect([...STORIETTE_API_METHODS].sort()).toEqual([...SPEC_API_METHODS].sort())
  })

  it('invoke 方法与 invoke 通道一一映射', () => {
    const mappedMethods = Object.keys(IPC_CHANNELS).sort()
    const invokeMethods = STORIETTE_API_METHODS.filter((method) => method !== 'onGenerationEvent')
    expect([...invokeMethods].sort()).toEqual(mappedMethods)
  })
})
