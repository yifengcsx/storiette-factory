import { describe, expect, it, vi } from 'vitest'
import { GENERATION_EVENT_CHANNEL } from '@core/contracts/ipc'
import type { GenerationEvent } from '@core/contracts/types'
import { attachGenerationEventForwarding, type EventWindowLike } from './events'

function makeWindow(options: { destroyed?: boolean; throwOnSend?: boolean } = {}) {
  const sent: Array<[string, unknown]> = []
  const closedListeners: Array<() => void> = []
  const window: EventWindowLike = {
    webContents: {
      send: (channel, payload) => {
        if (options.throwOnSend === true) {
          throw new Error('webContents 已销毁')
        }
        sent.push([channel, payload])
      },
      isDestroyed: () => options.destroyed === true,
    },
    once: (event, listener) => {
      if (event === 'closed') {
        closedListeners.push(listener)
      }
    },
  }
  const close = (): void => {
    for (const listener of closedListeners) {
      listener()
    }
  }
  return { window, sent, close }
}

function makeStorySource() {
  let listener: ((event: GenerationEvent) => void) | null = null
  const unsubscribe = vi.fn(() => {
    listener = null
  })
  return {
    source: {
      subscribe: (next: (event: GenerationEvent) => void) => {
        listener = next
        return unsubscribe
      },
    },
    unsubscribe,
    emit: (event: GenerationEvent) => listener?.(event),
    hasListener: () => listener !== null,
  }
}

const STATE_EVENT: GenerationEvent = {
  type: 'state',
  generationId: 'gen-1',
  phase: 'generating',
}

describe('story:generation-event 转发', () => {
  it('把 StoryService 事件发到主窗口的唯一事件通道', () => {
    const { window, sent } = makeWindow()
    const { source, emit } = makeStorySource()
    attachGenerationEventForwarding({ story: source, window })

    emit(STATE_EVENT)

    expect(sent).toEqual([[GENERATION_EVENT_CHANNEL, STATE_EVENT]])
  })

  it('窗口已销毁时不再发送', () => {
    const { window, sent } = makeWindow({ destroyed: true })
    const { source, emit } = makeStorySource()
    attachGenerationEventForwarding({ story: source, window })

    emit(STATE_EVENT)

    expect(sent).toEqual([])
  })

  it('窗口 closed 后退订，迟到事件不再发送', () => {
    const { window, sent, close } = makeWindow()
    const { source, emit, unsubscribe, hasListener } = makeStorySource()
    attachGenerationEventForwarding({ story: source, window })

    expect(hasListener()).toBe(true)
    close()

    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(hasListener()).toBe(false)
    emit(STATE_EVENT)
    expect(sent).toEqual([])
  })

  it('返回的退订函数可重复调用且只退订一次', () => {
    const { window } = makeWindow()
    const { source, unsubscribe } = makeStorySource()
    const detach = attachGenerationEventForwarding({ story: source, window })

    detach()
    detach()

    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('发送失败只记日志，不打断生成管线', () => {
    const { window } = makeWindow({ throwOnSend: true })
    const { source, emit } = makeStorySource()
    const warn = vi.fn()
    attachGenerationEventForwarding({
      story: source,
      window,
      logger: { warn, debug: vi.fn(), info: vi.fn(), error: vi.fn() },
    })

    expect(() => emit(STATE_EVENT)).not.toThrow()
    expect(warn).toHaveBeenCalledWith('story.event.forward-failed', {
      type: 'state',
      reason: 'Error',
    })
  })
})
