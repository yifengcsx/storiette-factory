import { describe, expect, it } from 'vitest'
import type { GenerationEvent } from '../contracts/types'
import type { Logger } from '../logging/logger'
import { createGenerationEvents } from './events'

function stateEvent(generationId = 'gen-1'): GenerationEvent {
  return { type: 'state', generationId, phase: 'generating' }
}

interface RecordingLogger extends Logger {
  errors: Array<{ event: string; context?: Record<string, unknown> }>
}

function createRecordingLogger(): RecordingLogger {
  const errors: RecordingLogger['errors'] = []
  return {
    errors,
    debug() {},
    info() {},
    warn() {},
    error(event, context) {
      errors.push({ event, context })
    },
  }
}

describe('生成事件订阅', () => {
  it('subscribe 返回退订函数；退订后不再收到事件', () => {
    const events = createGenerationEvents(createRecordingLogger())
    const received: GenerationEvent[] = []
    const unsubscribe = events.subscribe((event) => received.push(event))

    events.emit(stateEvent('gen-1'))
    unsubscribe()
    events.emit(stateEvent('gen-2'))

    expect(received).toEqual([stateEvent('gen-1')])
  })

  it('订阅者抛异常不打断其他订阅者，并记错误日志', () => {
    const logger = createRecordingLogger()
    const events = createGenerationEvents(logger)
    const received: GenerationEvent[] = []

    events.subscribe(() => {
      throw new Error('订阅者炸了')
    })
    events.subscribe((event) => received.push(event))

    expect(() => events.emit(stateEvent())).not.toThrow()
    expect(received).toEqual([stateEvent()])
    expect(logger.errors).toHaveLength(1)
    expect(logger.errors[0]?.event).toBe('story.event.listener-failed')
  })

  it('退订不影响同一轮已开始的派发', () => {
    const events = createGenerationEvents(createRecordingLogger())
    const received: string[] = []
    let unsubscribeSecond = (): void => {}

    events.subscribe(() => {
      received.push('first')
      unsubscribeSecond()
    })
    unsubscribeSecond = events.subscribe(() => received.push('second'))

    events.emit(stateEvent())
    events.emit(stateEvent())

    expect(received).toEqual(['first', 'second', 'first'])
  })
})
