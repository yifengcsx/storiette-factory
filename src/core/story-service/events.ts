import type { GenerationEvent } from '../contracts/types'
import type { Logger } from '../logging/logger'

/** 生成事件监听器；main 把它转发到 `story:generation-event`（spec §6.1）。 */
export type GenerationEventListener = (event: GenerationEvent) => void

export interface GenerationEvents {
  /** 返回退订函数；重复调用退订安全。 */
  subscribe(listener: GenerationEventListener): () => void
  /** 同步派发；单个订阅者抛异常只记日志，不打断管线与其他订阅者。 */
  emit(event: GenerationEvent): void
}

/**
 * 单向事件总线（spec §3.2）。
 *
 * 事件只承载进度与结果，不含提示词、密钥或图片 URL；订阅者异常由总线
 * 吞掉并记日志，保证生成管线不被 UI 层的不稳定代码打断。
 */
export function createGenerationEvents(logger: Logger): GenerationEvents {
  const listeners = new Set<GenerationEventListener>()

  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    emit(event) {
      // 快照派发：派发过程中新增/退订不会改变本轮已确定的接收者。
      for (const listener of [...listeners]) {
        try {
          listener(event)
        } catch (error) {
          logger.error('story.event.listener-failed', {
            type: event.type,
            reason: error instanceof Error ? error.name : 'unknown',
          })
        }
      }
    },
  }
}
