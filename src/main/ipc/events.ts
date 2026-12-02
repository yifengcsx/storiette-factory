import { GENERATION_EVENT_CHANNEL } from '@core/contracts/ipc'
import type { GenerationEvent } from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'

/**
 * `StoryService` → `story:generation-event` 的单向转发（spec §3.2 / §6.2）。
 *
 * 只绑定当前主窗口：窗口 `closed` 时退订；已销毁或发送失败只记日志，
 * 绝不让 UI 层的不稳定状态打断生成管线。多个窗口不广播。
 */

export interface EventWebContentsLike {
  send(channel: string, payload: unknown): void
  isDestroyed(): boolean
}

export interface EventWindowLike {
  webContents: EventWebContentsLike
  once(event: 'closed', listener: () => void): void
}

export interface GenerationEventSource {
  subscribe(listener: (event: GenerationEvent) => void): () => void
}

export interface AttachGenerationEventOptions {
  story: GenerationEventSource
  window: EventWindowLike
  logger?: Logger
}

export function attachGenerationEventForwarding(options: AttachGenerationEventOptions): () => void {
  const { story, window, logger } = options
  let active = true

  const listener = (event: GenerationEvent): void => {
    if (!active || window.webContents.isDestroyed()) {
      return
    }
    try {
      window.webContents.send(GENERATION_EVENT_CHANNEL, event)
    } catch (error) {
      logger?.warn('story.event.forward-failed', {
        type: event.type,
        reason: error instanceof Error ? error.name : 'unknown',
      })
    }
  }

  const unsubscribe = story.subscribe(listener)
  const detach = (): void => {
    if (!active) {
      return
    }
    active = false
    unsubscribe()
  }

  window.once('closed', detach)
  return detach
}
