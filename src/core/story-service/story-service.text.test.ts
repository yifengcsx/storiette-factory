import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import { countCjkHan } from '../validation/cjk-count'
import type { RawStoryOutput } from '../validation/types'
import {
  createHarness,
  illustrationEvents,
  makeRawStory,
  rawStoryJson,
  recordEvents,
  statePhases,
  waitFor,
  waitForTerminal,
} from './test-support'

const INPUT = { ageBand: '6-7' as const, mode: 'inspiration' as const, inspiration: '一条红围巾' }

function tooShortStory(): RawStoryOutput {
  return makeRawStory({
    paragraphs: ['太短了。', '还是很短。', '短得不够。'],
    scenes: [
      {
        after_paragraph: 1,
        description: '第一张插图的描述足够长，用来占住场景位置，确保字段层通过。',
      },
      {
        after_paragraph: 2,
        description: '第二张插图的描述足够长，用来占住场景位置，确保字段层通过。',
      },
    ],
  })
}

describe('文本阶段（spec §3、§4.3、§4.4）', () => {
  it('文本 HTTP 失败 → failed(stage=text)、图像零调用、无故事行', async () => {
    const harness = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '网络错误', { reason: 'network' })],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('failed')
    if (terminal.type !== 'failed') {
      throw new Error('期望 failed')
    }
    expect(terminal.stage).toBe('text')
    expect(terminal.error.code).toBe('E_TEXT_API')
    expect(terminal.canRetry).toBe(true)

    expect(statePhases(recorder.events, generationId)).toEqual(['generating'])
    expect(harness.images.calls).toHaveLength(0)
    expect(harness.repository.inserts).toHaveLength(0)
  })

  it('连续两次校验失败 → failed(stage=validation)，文本恰 2 次、图像零调用', async () => {
    const harness = createHarness({
      textResponses: [rawStoryJson(tooShortStory()), rawStoryJson(tooShortStory())],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('failed')
    if (terminal.type !== 'failed') {
      throw new Error('期望 failed')
    }
    expect(terminal.stage).toBe('validation')
    expect(terminal.error.code).toBe('E_VALIDATION_FAILED')
    expect(terminal.error.details).toMatchObject({ issues: expect.any(Array) })
    const issues = (terminal.error.details as { issues: unknown[] }).issues
    expect(issues.length).toBeGreaterThan(0)

    expect(harness.text.calls).toHaveLength(2)
    expect(harness.images.calls).toHaveLength(0)
    expect(harness.repository.inserts).toHaveLength(0)
    expect(statePhases(recorder.events, generationId)).toEqual([
      'generating',
      'validating',
      'rewriting',
    ])
  })

  it('重写请求带上一次诊断', async () => {
    const harness = createHarness({
      textResponses: [rawStoryJson(tooShortStory()), rawStoryJson(tooShortStory())],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const rewriteUserMessage = harness.text.calls[1]?.messages[1]?.content ?? ''
    expect(rewriteUserMessage).toContain('上次输出未通过校验')
    expect(rewriteUserMessage).toContain('字数')
  })

  it('JSON 解析失败的重写附原始输出前 500 字', async () => {
    const brokenOutput = '抱歉，我先解释一下。' + '这'.repeat(600)
    const harness = createHarness({
      textResponses: [brokenOutput, rawStoryJson(tooShortStory())],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const rewriteUserMessage = harness.text.calls[1]?.messages[1]?.content ?? ''
    expect(rewriteUserMessage).toContain('原始输出（前 500 字）')
    expect(rewriteUserMessage).toContain('抱歉，我先解释一下。')

    const excerptLine = rewriteUserMessage.split('\n').find((line) => line.startsWith('抱歉'))
    expect(excerptLine).toBeDefined()
    expect(Array.from(excerptLine ?? '')).toHaveLength(500)
  })

  it('自动重写通过后进入 illustrating 并只调用一次重写', async () => {
    const valid = rawStoryJson()
    const harness = createHarness({
      textResponses: [rawStoryJson(tooShortStory()), valid],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    expect(harness.text.calls).toHaveLength(2)
    expect(statePhases(recorder.events, generationId)).toEqual([
      'generating',
      'validating',
      'rewriting',
      'illustrating',
    ])
    expect(illustrationEvents(recorder.events, generationId).length).toBeGreaterThan(0)
  })

  it('文本失败后手动重试：同输入重跑文本并完成，图像调用只在闸门通过后发生', async () => {
    const harness = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '网络错误'), rawStoryJson()],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const failed = await waitForTerminal(recorder, generationId)
    expect(failed.type).toBe('failed')

    await harness.service.retryGeneration({ generationId })
    await waitFor(
      () =>
        recorder.events.some(
          (event) => event.type === 'done' && event.generationId === generationId,
        ),
      '重试后入库',
    )

    expect(harness.text.calls).toHaveLength(2)
    expect(harness.images.calls).toHaveLength(2)
    expect(harness.repository.inserts).toHaveLength(1)
    expect(harness.text.calls[1]?.messages[1]?.content).toContain('灵感（原文）：一条红围巾')
    expect(harness.text.calls[1]?.messages[1]?.content).not.toContain('上次输出未通过校验')
    expect(statePhases(recorder.events, generationId)).toEqual([
      'generating',
      'generating',
      'validating',
      'illustrating',
    ])
  })

  it('validation 失败后重试：带上次诊断，通过后完成', async () => {
    const harness = createHarness({
      textResponses: [rawStoryJson(tooShortStory()), rawStoryJson(tooShortStory()), rawStoryJson()],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const failed = await waitForTerminal(recorder, generationId)
    expect(failed.type).toBe('failed')

    await harness.service.retryGeneration({ generationId })
    await waitFor(
      () =>
        recorder.events.some(
          (event) => event.type === 'done' && event.generationId === generationId,
        ),
      '重试后入库',
    )

    expect(harness.text.calls).toHaveLength(3)
    expect(harness.text.calls[2]?.messages[1]?.content).toContain('上次输出未通过校验')
    expect(harness.text.calls[2]?.messages[1]?.content).toContain('字数')
    expect(statePhases(recorder.events, generationId)).toEqual([
      'generating',
      'validating',
      'rewriting',
      'generating',
      'validating',
      'illustrating',
    ])
  })

  it('通过闸门的故事字数按 CJK 口径落在硬边界内', () => {
    const count = countCjkHan(makeRawStory().paragraphs.join(''))
    expect(count).toBe(378)
    expect(count).toBeGreaterThanOrEqual(300)
    expect(count).toBeLessThanOrEqual(800)
  })
})
