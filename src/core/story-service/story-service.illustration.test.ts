import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import { storyImageUrl } from '../contracts/urls'
import type { RawStoryOutput } from '../validation/types'
import {
  createHarness,
  deferred,
  generatedImage,
  illustrationEvents,
  makeRawStory,
  rawStoryJson,
  recordEvents,
  THREE_SCENES,
  waitFor,
  waitForTerminal,
} from './test-support'

const INPUT = { ageBand: '6-7' as const, mode: 'inspiration' as const, inspiration: '一条红围巾' }

function illustrationFailure() {
  return serviceError(ERROR_CODES.illustrationFailed, '图像任务失败')
}

function failedEventFor(
  events: ReturnType<typeof illustrationEvents>,
  sceneIndex: number,
  attempt: number,
) {
  return events.some(
    (event) =>
      event.sceneIndex === sceneIndex && event.status === 'failed' && event.attempt === attempt,
  )
}

describe('插图失败与重试（验收 4）', () => {
  it('全部失败 → failed(stage=illustration) 且无故事行；单张不自动重试', async () => {
    let failing = true
    const harness = createHarness({
      imageResponder: () => {
        if (failing) {
          throw illustrationFailure()
        }
        return generatedImage()
      },
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('failed')
    if (terminal.type !== 'failed') {
      throw new Error('期望 failed')
    }
    expect(terminal.stage).toBe('illustration')
    expect(terminal.error.code).toBe('E_ILLUSTRATION_FAILED')
    expect(terminal.canRetry).toBe(true)
    expect(harness.images.calls).toHaveLength(2)
    expect(harness.repository.inserts).toHaveLength(0)
    expect(harness.illustrationStore.saveTempCalls).toHaveLength(0)

    const events = illustrationEvents(recorder.events, generationId)
    expect(events.filter((event) => event.status === 'generating')).toHaveLength(2)
    expect(events.filter((event) => event.status === 'failed')).toHaveLength(2)
    expect(
      events.filter((event) => event.status === 'generating').every((event) => event.attempt === 1),
    ).toBe(true)

    // failed 态不允许单张重试/跳过。
    await expect(
      harness.service.retryIllustration({ generationId, sceneIndex: 0 }),
    ).rejects.toMatchObject({ code: 'E_INVALID_STATE' })
    await expect(
      harness.service.skipIllustration({ generationId, sceneIndex: 0 }),
    ).rejects.toMatchObject({ code: 'E_INVALID_STATE' })
  })

  it('重试 illustration 只重跑插图，文本调用次数不增加', async () => {
    let failing = true
    const harness = createHarness({
      imageResponder: () => {
        if (failing) {
          throw illustrationFailure()
        }
        return generatedImage()
      },
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const firstTerminal = await waitForTerminal(recorder, generationId)
    expect(firstTerminal.type).toBe('failed')

    failing = false
    await harness.service.retryGeneration({ generationId })
    await waitFor(
      () =>
        recorder.events.some(
          (event) => event.type === 'done' && event.generationId === generationId,
        ),
      '重试后入库',
    )

    expect(harness.text.calls).toHaveLength(1)
    expect(harness.images.calls).toHaveLength(4)
    expect(harness.repository.inserts).toHaveLength(1)

    const events = illustrationEvents(recorder.events, generationId)
    for (const sceneIndex of [0, 1]) {
      const statuses = events
        .filter((event) => event.sceneIndex === sceneIndex)
        .map((event) => `${event.status}:${event.attempt}`)
      expect(statuses).toEqual([
        'pending:0',
        'generating:1',
        'failed:1',
        'pending:1',
        'generating:2',
        'ready:2',
      ])
    }
  })
})

describe('部分插图可用（验收 5、6）', () => {
  it('2 ready + 1 skipped → done，只保存 ready 的两张，封面取最小 ready scene_index', async () => {
    const raw = makeRawStory({ scenes: THREE_SCENES.map((scene) => ({ ...scene })) })
    const second = deferred<ReturnType<typeof generatedImage>>()
    const third = deferred<ReturnType<typeof generatedImage>>()
    const harness = createHarness({
      textResponses: [rawStoryJson(raw)],
      imageResponder: (request) => {
        if (request.prompt.includes(THREE_SCENES[0]!.description)) {
          throw illustrationFailure()
        }
        if (request.prompt.includes(THREE_SCENES[1]!.description)) {
          return second.promise
        }
        return third.promise
      },
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.images.calls.length === 3, '三张插图都已提交')
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 0, 1),
      '第一张失败',
    )

    // attempt 1 不允许跳过。
    await expect(
      harness.service.skipIllustration({ generationId, sceneIndex: 0 }),
    ).rejects.toMatchObject({ code: 'E_INVALID_STATE' })

    // 手动重试一次仍失败（attempt=2）。
    await harness.service.retryIllustration({ generationId, sceneIndex: 0 })
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 0, 2),
      '第一张第二次失败',
    )

    // attempt ≥ 2 允许跳过；其余两张仍在生成，暂不结算。
    await harness.service.skipIllustration({ generationId, sceneIndex: 0 })
    expect(
      illustrationEvents(recorder.events, generationId).some(
        (event) => event.sceneIndex === 0 && event.status === 'skipped',
      ),
    ).toBe(true)
    expect(harness.repository.inserts).toHaveLength(0)

    second.resolve(generatedImage())
    third.resolve(generatedImage())

    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('done')
    if (terminal.type !== 'done') {
      throw new Error('期望 done')
    }
    expect(terminal.story.coverUrl).toBe(storyImageUrl(generationId, '1.png'))

    const insert = harness.repository.inserts[0]!
    expect(insert.illustrations.map((illustration) => illustration.sceneIndex)).toEqual([1, 2])
    expect(insert.illustrations.map((illustration) => illustration.fileName)).toEqual([
      '1.png',
      '2.png',
    ])
    expect(harness.illustrationStore.saveTempCalls.map((call) => call.sceneIndex)).toEqual([1, 2])
  })

  it('最后一帧在服务端也允许跳过；跳过后 ready=0 → failed(illustration)', async () => {
    const scene0 = deferred<ReturnType<typeof generatedImage>>()
    const harness = createHarness({
      imageResponder: (request) => {
        if (request.prompt.includes(makeRawStory().scenes[0]!.description)) {
          return scene0.promise
        }
        throw illustrationFailure()
      },
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.images.calls.length === 2, '两张都已提交')
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 1, 1),
      '第二张失败',
    )

    await harness.service.retryIllustration({ generationId, sceneIndex: 1 })
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 1, 2),
      '第二张第二次失败',
    )

    // 只剩第一张在途，服务端仍允许跳过已连续失败两次的第二张。
    await harness.service.skipIllustration({ generationId, sceneIndex: 1 })
    scene0.reject(illustrationFailure())

    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('failed')
    if (terminal.type !== 'failed') {
      throw new Error('期望 failed')
    }
    expect(terminal.stage).toBe('illustration')
    expect(harness.repository.inserts).toHaveLength(0)
  })
})

describe('手动重试单张插图（验收 4、6）', () => {
  it('优先 retryDownload；成功时不再调用 generateOne', async () => {
    const raw = makeRawStory()
    const scene1 = deferred<ReturnType<typeof generatedImage>>()
    let scene0Calls = 0
    const harness = createHarness({
      imageResponder: (request) => {
        if (request.prompt.includes(raw.scenes[0]!.description)) {
          scene0Calls += 1
          if (scene0Calls === 1) {
            throw illustrationFailure()
          }
          return generatedImage()
        }
        return scene1.promise
      },
      imageRetryResponder: () => generatedImage(),
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 0, 1),
      '第一张失败',
    )

    await harness.service.retryIllustration({ generationId, sceneIndex: 0 })
    await waitFor(
      () =>
        illustrationEvents(recorder.events, generationId).some(
          (event) => event.sceneIndex === 0 && event.status === 'ready' && event.attempt === 2,
        ),
      '第一张手动重试成功',
    )

    expect(harness.images.retryCalls).toHaveLength(1)
    // retryDownload 与首次生成共用同一个场景级重试凭据。
    expect(harness.images.retryCalls[0]?.retryKey).toBe(`${generationId}:0`)
    expect(harness.images.calls.map((call) => call.retryKey).sort()).toEqual([
      `${generationId}:0`,
      `${generationId}:1`,
    ])
    expect(harness.images.calls).toHaveLength(2)
    expect(harness.repository.inserts).toHaveLength(0)

    scene1.resolve(generatedImage())
    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('done')
  })

  it('retryDownload 抛错时不回退 generateOne：场景失败且零额外提交', async () => {
    const raw = makeRawStory()
    const scene1 = deferred<ReturnType<typeof generatedImage>>()
    let scene0Calls = 0
    const harness = createHarness({
      imageResponder: (request) => {
        if (request.prompt.includes(raw.scenes[0]!.description)) {
          scene0Calls += 1
          if (scene0Calls === 1) {
            throw illustrationFailure()
          }
          return generatedImage()
        }
        return scene1.promise
      },
      // 瞬时服务端错误：客户端按约定直接抛错，由用户再次手动重试。
      imageRetryResponder: () => {
        throw serviceError(ERROR_CODES.illustrationFailed, '图像服务暂时不可用', { status: 503 })
      },
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 0, 1),
      '第一张失败',
    )

    const submitsBeforeRetry = harness.images.calls.length
    await harness.service.retryIllustration({ generationId, sceneIndex: 0 })
    await waitFor(
      () => failedEventFor(illustrationEvents(recorder.events, generationId), 0, 2),
      '第一张第二次失败',
    )

    expect(harness.images.retryCalls).toHaveLength(1)
    expect(harness.images.retryCalls[0]?.retryKey).toBe(`${generationId}:0`)
    // core 不得再调用 generateOne 重新提交；提交次数保持零增量。
    expect(harness.images.calls).toHaveLength(submitsBeforeRetry)
    expect(scene0Calls).toBe(1)

    // 连续失败 2 次后可跳过，其余场景正常完成并入库。
    await harness.service.skipIllustration({ generationId, sceneIndex: 0 })
    scene1.resolve(generatedImage())
    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('done')
  })
})

describe('失败会话的重试入口', () => {
  it('未知 generationId → E_NOT_FOUND；非 failed 状态的重试 → E_INVALID_STATE', async () => {
    const harness = createHarness()
    const raw: RawStoryOutput = makeRawStory()
    harness.text.responses.length = 0
    const text = deferred<string>()
    harness.text.enqueue(() => text.promise)

    await expect(
      harness.service.retryGeneration({ generationId: 'missing' }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' })

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')
    await expect(harness.service.retryGeneration({ generationId })).rejects.toMatchObject({
      code: 'E_INVALID_STATE',
    })

    text.resolve(JSON.stringify(raw))
  })
})
