import { describe, expect, it } from 'vitest'
import type { GenerationEvent } from '../contracts/types'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import {
  createHarness,
  DEFAULT_SCENES,
  deferred,
  generatedImage,
  makeRawStory,
  rawStoryJson,
  recordEvents,
  THREE_SCENES,
  waitFor,
  waitForTerminal,
  type TextResponse,
} from './test-support'

const INPUT = { ageBand: '6-7' as const, mode: 'inspiration' as const, inspiration: '一条红围巾' }

function failedEvent(events: readonly GenerationEvent[], generationId: string) {
  const event = events.find(
    (candidate) => candidate.type === 'failed' && candidate.generationId === generationId,
  )
  if (event === undefined || event.type !== 'failed') {
    throw new Error('期望 failed 事件')
  }
  return event
}

async function textFailureReason(response: TextResponse): Promise<string> {
  const harness = createHarness({ textResponses: [response] })
  const recorder = recordEvents(harness.service)
  const { generationId } = await harness.service.generate(INPUT)
  await waitForTerminal(recorder, generationId)
  return failedEvent(recorder.events, generationId).reason
}

describe('失败诊断（v1.1 票 12：reason 与本次运行耗时）', () => {
  it('文本超时 → reason=timeout；elapsedMs 用注入时钟从本次运行起点计算', async () => {
    const start = new Date('2026-12-02T12:00:00.000Z')
    const harness = createHarness({ now: start })
    const pending = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => pending.promise)
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')

    harness.clock.setNow(new Date(start.getTime() + 7_000))
    pending.reject(
      serviceError(ERROR_CODES.textApi, '等待超时', { reason: 'timeout', timeoutMs: 120_000 }),
    )

    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('failed')
    const failed = failedEvent(recorder.events, generationId)
    expect(failed.reason).toBe('timeout')
    expect(failed.elapsedMs).toBe(7_000)
  })

  it('文本网络错误 → network；401/403 → auth；429 → rate_limit；其余 → internal', async () => {
    expect(
      await textFailureReason(serviceError(ERROR_CODES.textApi, '网络错误', { reason: 'network' })),
    ).toBe('network')
    expect(
      await textFailureReason(serviceError(ERROR_CODES.textApi, '鉴权失败', { status: 401 })),
    ).toBe('auth')
    expect(
      await textFailureReason(serviceError(ERROR_CODES.textApi, '鉴权失败', { status: 403 })),
    ).toBe('auth')
    expect(
      await textFailureReason(serviceError(ERROR_CODES.textApi, '请求过多', { status: 429 })),
    ).toBe('rate_limit')
    expect(
      await textFailureReason(serviceError(ERROR_CODES.textApi, '服务错误', { status: 500 })),
    ).toBe('internal')
    expect(await textFailureReason(new Error('boom'))).toBe('internal')
  })

  it('校验失败 → validation；插图失败 → illustration', async () => {
    const broken = '这不是 JSON'
    const validationHarness = createHarness({ textResponses: [broken, broken] })
    const validationRecorder = recordEvents(validationHarness.service)
    const validation = await validationHarness.service.generate(INPUT)
    await waitForTerminal(validationRecorder, validation.generationId)
    expect(failedEvent(validationRecorder.events, validation.generationId).reason).toBe(
      'validation',
    )

    const illustrationHarness = createHarness({
      imageResponder: () => {
        throw serviceError(ERROR_CODES.illustrationFailed, '图像任务失败')
      },
    })
    const illustrationRecorder = recordEvents(illustrationHarness.service)
    const illustration = await illustrationHarness.service.generate(INPUT)
    await waitForTerminal(illustrationRecorder, illustration.generationId)
    expect(failedEvent(illustrationRecorder.events, illustration.generationId).reason).toBe(
      'illustration',
    )
  })

  it('插图错误本身带明确原因时按错误原因（timeout / auth / rate_limit）', async () => {
    const reasonFor = async (error: ReturnType<typeof serviceError>): Promise<string> => {
      const harness = createHarness({
        imageResponder: () => {
          throw error
        },
      })
      const recorder = recordEvents(harness.service)
      const { generationId } = await harness.service.generate(INPUT)
      await waitForTerminal(recorder, generationId)
      return failedEvent(recorder.events, generationId).reason
    }

    expect(
      await reasonFor(
        serviceError(ERROR_CODES.illustrationFailed, '提交图像任务超时', { reason: 'timeout' }),
      ),
    ).toBe('timeout')
    expect(
      await reasonFor(
        serviceError(ERROR_CODES.illustrationFailed, '鉴权失败，请检查图像接口密钥', {
          status: 401,
        }),
      ),
    ).toBe('auth')
    expect(
      await reasonFor(
        serviceError(ERROR_CODES.illustrationFailed, '请求过多，请稍后重试', { status: 429 }),
      ),
    ).toBe('rate_limit')
  })

  it('retryGeneration 重置本次运行起点：第二次失败只计算重试后的时间', async () => {
    const start = new Date('2026-12-02T12:00:00.000Z')
    const harness = createHarness({ now: start })
    harness.text.responses.length = 0
    const first = deferred<string>()
    const second = deferred<string>()
    harness.text.enqueue(() => first.promise)
    harness.text.enqueue(() => second.promise)
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 1, '首次文本调用开始')
    harness.clock.setNow(new Date(start.getTime() + 9_000))
    first.reject(serviceError(ERROR_CODES.textApi, '等待超时', { reason: 'timeout' }))
    await waitForTerminal(recorder, generationId)

    harness.clock.setNow(new Date(start.getTime() + 14_000))
    await harness.service.retryGeneration({ generationId })
    await waitFor(() => harness.text.calls.length === 2, '重试文本调用开始')

    harness.clock.setNow(new Date(start.getTime() + 16_000))
    second.reject(serviceError(ERROR_CODES.textApi, '等待超时', { reason: 'timeout' }))
    await waitFor(
      () =>
        recorder.events.filter(
          (event) => event.type === 'failed' && event.generationId === generationId,
        ).length === 2,
      '第二次失败',
    )

    const failed = recorder.events.filter(
      (event) => event.type === 'failed' && event.generationId === generationId,
    )
    expect(failed[0]).toMatchObject({ reason: 'timeout', elapsedMs: 9_000 })
    expect(failed[1]).toMatchObject({ reason: 'timeout', elapsedMs: 2_000 })
  })

  it('单张插图 retryIllustration / skipIllustration 不重置本次运行起点', async () => {
    const start = new Date('2026-12-02T12:00:00.000Z')
    const third = deferred<ReturnType<typeof generatedImage>>()
    const harness = createHarness({
      now: start,
      textResponses: [
        rawStoryJson(makeRawStory({ scenes: THREE_SCENES.map((scene) => ({ ...scene })) })),
      ],
      imageResponder: (request) => {
        if (request.prompt.includes(THREE_SCENES[2]!.description)) {
          return third.promise
        }
        throw serviceError(ERROR_CODES.illustrationFailed, '图像任务失败')
      },
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.images.calls.length === 3, '三张插图都已提交')
    await waitFor(
      () =>
        recorder.events.filter(
          (event) =>
            event.type === 'illustration' &&
            event.generationId === generationId &&
            event.status === 'failed' &&
            event.attempt === 1,
        ).length === 2,
      '前两张首次失败',
    )

    harness.clock.setNow(new Date(start.getTime() + 2_000))
    await harness.service.retryIllustration({ generationId, sceneIndex: 0 })
    await waitFor(
      () =>
        recorder.events.some(
          (event) =>
            event.type === 'illustration' &&
            event.generationId === generationId &&
            event.sceneIndex === 0 &&
            event.status === 'failed' &&
            event.attempt === 2,
        ),
      '第一张第二次失败',
    )

    harness.clock.setNow(new Date(start.getTime() + 5_000))
    await harness.service.retryIllustration({ generationId, sceneIndex: 1 })
    await waitFor(
      () =>
        recorder.events.some(
          (event) =>
            event.type === 'illustration' &&
            event.generationId === generationId &&
            event.sceneIndex === 1 &&
            event.status === 'failed' &&
            event.attempt === 2,
        ),
      '第二张第二次失败',
    )

    harness.clock.setNow(new Date(start.getTime() + 6_000))
    await harness.service.skipIllustration({ generationId, sceneIndex: 1 })

    harness.clock.setNow(new Date(start.getTime() + 7_000))
    third.reject(serviceError(ERROR_CODES.illustrationFailed, '图像任务失败'))
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('failed')
    expect(failedEvent(recorder.events, generationId)).toMatchObject({
      stage: 'illustration',
      reason: 'illustration',
      elapsedMs: 7_000,
    })
  })

  it('story.failed 日志带 stage/reason/elapsedMs', async () => {
    const harness = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '等待超时', { reason: 'timeout' })],
    })
    const recorder = recordEvents(harness.service)
    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const entry = harness.logger.entries.find((candidate) => candidate.event === 'story.failed')
    expect(entry).toMatchObject({
      level: 'error',
      context: { generationId, stage: 'text', reason: 'timeout', elapsedMs: 0 },
    })
  })

  it('story.illustration.failed 日志带 reason/code/message，且消息脱敏不含 URL、密钥与提示词', async () => {
    const harness = createHarness({
      imageResponder: () => {
        throw serviceError(
          ERROR_CODES.illustrationFailed,
          '网络错误 https://signed.example.com/a.png?token=sk-live-abc123',
        )
      },
    })
    const recorder = recordEvents(harness.service)
    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const entries = harness.logger.entries.filter(
      (candidate) => candidate.event === 'story.illustration.failed',
    )
    expect(entries).toHaveLength(DEFAULT_SCENES.length)
    for (const entry of entries) {
      expect(entry.level).toBe('warn')
      expect(entry.context).toMatchObject({
        generationId,
        reason: 'illustration',
        code: 'E_ILLUSTRATION_FAILED',
      })
      expect(typeof entry.context?.['message']).toBe('string')
    }

    const serialized = JSON.stringify(entries)
    expect(serialized).not.toContain('https://')
    expect(serialized).not.toContain('sk-live')
    expect(serialized).not.toContain('水彩画面柔和')
    expect(serialized).not.toContain(DEFAULT_SCENES[0]!.description)
  })

  it('插图错误本身带明确传输原因时，story.illustration.failed 按该原因归因', async () => {
    const harness = createHarness({
      imageResponder: () => {
        throw serviceError(ERROR_CODES.illustrationFailed, '提交图像任务超时', {
          reason: 'timeout',
        })
      },
    })
    const recorder = recordEvents(harness.service)
    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const entry = harness.logger.entries.find(
      (candidate) => candidate.event === 'story.illustration.failed',
    )
    expect(entry?.context).toMatchObject({
      generationId,
      reason: 'timeout',
      code: 'E_ILLUSTRATION_FAILED',
      message: '提交图像任务超时',
    })
  })
})
