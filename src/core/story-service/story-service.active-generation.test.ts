import { describe, expect, it } from 'vitest'
import type { ActiveGenerationView } from '../contracts/types'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import {
  createHarness,
  deferred,
  generatedImage,
  recordEvents,
  waitFor,
  waitForTerminal,
  type Deferred,
} from './test-support'

const INPUT = { ageBand: '6-7' as const, mode: 'inspiration' as const, inspiration: '一条红围巾' }

/** 只在 state 事件里同步抓一次查询；用于观测 validating 这类同步过渡阶段。 */
function captureOnPhase(
  harness: ReturnType<typeof createHarness>,
  phases: readonly string[],
): Promise<ActiveGenerationView | null>[] {
  const snapshots: Promise<ActiveGenerationView | null>[] = []
  harness.service.subscribe((event) => {
    if (event.type === 'state' && phases.includes(event.phase)) {
      snapshots.push(harness.service.getActiveGeneration())
    }
  })
  return snapshots
}

function holdFirstText(harness: ReturnType<typeof createHarness>): Deferred<string> {
  const pending = deferred<string>()
  harness.text.responses.length = 0
  harness.text.enqueue(() => pending.promise)
  return pending
}

describe('StoryService.getActiveGeneration（spec §1/§5 恢复查询）', () => {
  it('没有会话时返回 null', async () => {
    const harness = createHarness()

    await expect(harness.service.getActiveGeneration()).resolves.toBeNull()
  })

  it('generating 快照只含 generationId 与 phase，不携带配置、提示词、种子或插图状态', async () => {
    const harness = createHarness()
    const pending = holdFirstText(harness)
    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')

    const view = await harness.service.getActiveGeneration()

    // spec §1：只读快照，字段严格限于两项；提示词/密钥/年龄带/种子都不出现。
    expect(view).toEqual({ generationId, phase: 'generating' })
    expect(Object.keys(view ?? {}).sort()).toEqual(['generationId', 'phase'])
    // 纯查询：重复查询不改变会话。
    await expect(harness.service.getActiveGeneration()).resolves.toEqual({
      generationId,
      phase: 'generating',
    })
    pending.resolve('{"title":"占位"}')
    await harness.service.cancelGeneration({ generationId })
  })

  it('validating 阶段查询返回 validating（与 state 事件同步）', async () => {
    const harness = createHarness({
      textResponses: ['{"title":"不完整的故事"}', '{"title":"仍未完"}'],
    })
    const snapshots = captureOnPhase(harness, ['validating'])
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    expect(await Promise.all(snapshots)).toEqual([{ generationId, phase: 'validating' }])
  })

  it('rewriting 阶段（第二次文本调用在途）查询返回 rewriting', async () => {
    const pending = deferred<string>()
    const harness = createHarness({
      textResponses: ['{"title":"不完整的故事"}', () => pending.promise],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 2, '第二次文本调用开始')

    await expect(harness.service.getActiveGeneration()).resolves.toEqual({
      generationId,
      phase: 'rewriting',
    })

    pending.resolve('{"title":"仍未完"}')
    await waitForTerminal(recorder, generationId)
  })

  it('illustrating 阶段查询返回 illustrating，不暴露插图槽位状态', async () => {
    const image = deferred<ReturnType<typeof generatedImage>>()
    const harness = createHarness({
      imageResponder: () => image.promise,
    })
    const snapshots = captureOnPhase(harness, ['illustrating'])
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => snapshots.length > 0, '进入插图阶段')

    const view = await harness.service.getActiveGeneration()
    expect(view).toEqual({ generationId, phase: 'illustrating' })

    image.resolve(generatedImage())
    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('done')
  })

  it('failed 快照附带 failureStage（文本 / 校验）', async () => {
    const textFailure = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '服务错误', { status: 500 })],
    })
    const textRecorder = recordEvents(textFailure.service)
    const textRun = await textFailure.service.generate(INPUT)
    await waitForTerminal(textRecorder, textRun.generationId)

    await expect(textFailure.service.getActiveGeneration()).resolves.toEqual({
      generationId: textRun.generationId,
      phase: 'failed',
      failureStage: 'text',
    })

    const validationFailure = createHarness({ textResponses: ['非法 JSON', '非法 JSON'] })
    const validationRecorder = recordEvents(validationFailure.service)
    const validationRun = await validationFailure.service.generate(INPUT)
    await waitForTerminal(validationRecorder, validationRun.generationId)

    await expect(validationFailure.service.getActiveGeneration()).resolves.toEqual({
      generationId: validationRun.generationId,
      phase: 'failed',
      failureStage: 'validation',
    })
  })

  it('查询不改变失败会话：之后仍可 retryGeneration', async () => {
    const harness = createHarness({ textResponses: [new Error('boom')] })
    const recorder = recordEvents(harness.service)
    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    await harness.service.getActiveGeneration()
    await harness.service.getActiveGeneration()

    harness.text.enqueue('{"title":"重试后的故事"}')
    await harness.service.retryGeneration({ generationId })

    await expect(harness.service.getActiveGeneration()).resolves.toEqual({
      generationId,
      phase: 'generating',
    })
    await harness.service.cancelGeneration({ generationId })
  })

  it('done 与 cancelled 后返回 null', async () => {
    const doneHarness = createHarness()
    const doneRecorder = recordEvents(doneHarness.service)
    const doneRun = await doneHarness.service.generate(INPUT)
    const doneTerminal = await waitForTerminal(doneRecorder, doneRun.generationId)
    expect(doneTerminal.type).toBe('done')
    await expect(doneHarness.service.getActiveGeneration()).resolves.toBeNull()

    const cancelledHarness = createHarness()
    const pending = holdFirstText(cancelledHarness)
    const cancelledRun = await cancelledHarness.service.generate(INPUT)
    await waitFor(() => cancelledHarness.text.calls.length === 1, '文本调用开始')
    pending.resolve('{"title":"取消前的占位"}')
    await cancelledHarness.service.cancelGeneration({ generationId: cancelledRun.generationId })
    await expect(cancelledHarness.service.getActiveGeneration()).resolves.toBeNull()
  })
})
