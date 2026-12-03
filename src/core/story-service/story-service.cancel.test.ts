import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import {
  createHarness,
  deferred,
  generatedImage,
  makeRawStory,
  rawStoryJson,
  recordEvents,
  waitFor,
  waitForTerminal,
} from './test-support'

const INPUT = { ageBand: '6-7' as const, mode: 'inspiration' as const, inspiration: '一条红围巾' }

describe('取消生成（验收 7）', () => {
  it('文本阶段取消：中止请求、删临时目录、发 cancelled、释放 busy、无故事行', async () => {
    const harness = createHarness()
    const text = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => text.promise)
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')
    const signal = harness.text.calls[0]?.signal

    await harness.service.cancelGeneration({ generationId })

    expect(signal?.aborted).toBe(true)
    expect(harness.illustrationStore.deleteGenerationCalls).toEqual([generationId])
    expect(recorder.events).toContainEqual({ type: 'cancelled', generationId })
    expect(harness.repository.inserts).toHaveLength(0)

    // 已取消会话的 retry/skip → E_CANCELLED。
    await expect(harness.service.retryGeneration({ generationId })).rejects.toMatchObject({
      code: 'E_CANCELLED',
    })
    await expect(
      harness.service.retryIllustration({ generationId, sceneIndex: 0 }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })
    await expect(
      harness.service.skipIllustration({ generationId, sceneIndex: 0 }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })

    // busy 已释放：可以开始下一篇。
    harness.text.enqueue(rawStoryJson())
    const second = await harness.service.generate(INPUT)
    expect(second.generationId).not.toBe(generationId)
    const terminal = await waitForTerminal(recorder, second.generationId)
    expect(terminal.type).toBe('done')
  })

  it('插图阶段取消：中止在途图像请求、删临时目录、不发 done、无故事行', async () => {
    const scene0 = deferred<ReturnType<typeof generatedImage>>()
    const scene1 = deferred<ReturnType<typeof generatedImage>>()
    const pending = [scene0, scene1]
    const harness = createHarness({
      imageResponder: () => pending.shift()!.promise,
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.images.calls.length === 2, '两张插图在途')
    const signals = harness.images.calls.map((call) => call.signal)

    await harness.service.cancelGeneration({ generationId })

    expect(signals.every((signal) => signal?.aborted === true)).toBe(true)
    expect(harness.illustrationStore.deleteGenerationCalls).toEqual([generationId])
    expect(recorder.events).toContainEqual({ type: 'cancelled', generationId })
    expect(
      recorder.events.some((event) => event.type === 'done' && event.generationId === generationId),
    ).toBe(false)
    expect(harness.repository.inserts).toHaveLength(0)
    expect(harness.illustrationStore.promoteCalls).toHaveLength(0)

    // 取消后的 generate 不再被占用。
    harness.text.enqueue(rawStoryJson())
    const { generationId: nextId } = await harness.service.generate(INPUT)
    expect(nextId).not.toBe(generationId)
  })

  it('failed 会话也可取消；取消后释放 busy', async () => {
    const harness = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '网络错误')],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const failed = await waitForTerminal(recorder, generationId)
    expect(failed.type).toBe('failed')

    await harness.service.cancelGeneration({ generationId })

    expect(recorder.events).toContainEqual({ type: 'cancelled', generationId })
    expect(harness.illustrationStore.deleteGenerationCalls).toEqual([generationId])

    harness.text.enqueue(rawStoryJson(makeRawStory()))
    const { generationId: nextId } = await harness.service.generate(INPUT)
    expect(nextId).not.toBe(generationId)
  })
})

describe('取消的错误语义', () => {
  it('未知会话 → E_NOT_FOUND；已完成的会话已销毁 → E_NOT_FOUND', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    await expect(
      harness.service.cancelGeneration({ generationId: 'missing' }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' })

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('done')

    await expect(harness.service.cancelGeneration({ generationId })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    })
  })
})
