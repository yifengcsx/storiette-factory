import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import type { StoryDigest } from '../contracts/types'
import {
  createHarness,
  makeRawStory,
  makeSurpriseStory,
  rawStoryJson,
  recordEvents,
  waitFor,
  waitForTerminal,
} from './test-support'

function recentDigest(index: number): StoryDigest {
  return {
    title: `旧故事${index}`,
    oneLiner: `这是第 ${index} 篇旧故事的一句话梗概`,
    mainTag: '友谊',
    endingForm: '物件式',
  }
}

describe('换一篇沿用主题方向（spec §3）', () => {
  it('同一方向重新抽种子，避免清单不再要求主标签与最近一篇不同', async () => {
    const harness = createHarness({
      random: () => 0.6,
      textResponses: [
        rawStoryJson(makeSurpriseStory({}, '好奇心')),
        rawStoryJson(makeSurpriseStory({ title: '山谷里的好奇心' }, '好奇心')),
      ],
    })
    const recorder = recordEvents(harness.service)

    const first = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      preferredTags: ['勇气', '好奇心'],
    })
    const firstTerminal = await waitForTerminal(recorder, first.generationId)
    expect(firstTerminal.type).toBe('done')
    expect(harness.repository.inserts[0]?.story.preferredTags).toEqual(['勇气', '好奇心'])

    harness.repository.recentRows = [
      {
        title: makeRawStory().title,
        oneLiner: makeRawStory().one_liner,
        mainTag: '分享',
        endingForm: '物件式',
      },
      recentDigest(1),
    ]

    const second = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      regenerate: true,
      preferredTags: ['勇气', '好奇心'],
    })
    const secondTerminal = await waitForTerminal(recorder, second.generationId)
    expect(secondTerminal.type).toBe('done')

    const message = harness.text.calls[1]?.messages[1]?.content ?? ''
    expect(message).toContain('模式：换一篇（随机惊喜）')
    expect(message).toContain('主标签：好奇心')
    expect(message).toContain('倾向主题（尽量涉及，不强制）：勇气')
    expect(message).toContain('避免清单（最近 5 篇')
    expect(message).toContain('《春风里的红围巾》')
    expect(message).not.toContain('主标签不得与最近一篇相同')
    expect(message).toContain('ending_form 不得与最近一篇相同')
    expect(harness.repository.inserts[1]?.story.preferredTags).toEqual(['勇气', '好奇心'])
  })
})

describe('换一篇与避免清单（验收 10）', () => {
  it('随机惊喜 regenerate：避免清单含最近 5 篇、字段正确，并重新抽种子', async () => {
    const rngValues = [0, 0, 0, 0, 0, 0.99, 0.99, 0.99, 0.99, 0.99]
    let rngIndex = 0
    const harness = createHarness({
      textResponses: [
        rawStoryJson(makeSurpriseStory()),
        rawStoryJson(makeSurpriseStory({ title: '山谷里的小女孩' }, '身份与归属')),
      ],
      random: () => rngValues[rngIndex++] ?? 0,
    })
    const recorder = recordEvents(harness.service)

    const first = await harness.service.generate({ ageBand: '6-7', mode: 'surprise' })
    const firstTerminal = await waitForTerminal(recorder, first.generationId)
    expect(firstTerminal.type).toBe('done')

    const firstMessage = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(firstMessage).toContain('主标签：勇气')
    expect(firstMessage).not.toContain('避免清单')

    harness.repository.recentRows = [
      {
        title: makeRawStory().title,
        oneLiner: makeRawStory().one_liner,
        mainTag: '勇气',
        endingForm: '物件式',
      },
      recentDigest(1),
      recentDigest(2),
      recentDigest(3),
      recentDigest(4),
    ]

    const second = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      regenerate: true,
    })
    const secondTerminal = await waitForTerminal(recorder, second.generationId)
    expect(secondTerminal.type).toBe('done')

    const secondMessage = harness.text.calls[1]?.messages[1]?.content ?? ''
    expect(secondMessage).toContain('模式：换一篇（随机惊喜）')
    expect(secondMessage).toContain('避免清单（最近 5 篇')
    expect(secondMessage).toContain(
      '1. 《春风里的红围巾》｜小松鼠把心爱的红围巾送给发抖的小兔子，友谊在春风里悄悄发芽。｜主标签：勇气｜结局：物件式',
    )
    for (let index = 1; index <= 4; index += 1) {
      const digest = recentDigest(index)
      expect(secondMessage).toContain(
        `${index + 1}. 《${digest.title}》｜${digest.oneLiner}｜主标签：${digest.mainTag}｜结局：${digest.endingForm}`,
      )
    }

    // 重新抽种子：0.99 → 社群/身份与归属 + 圆圆（40 人并集末位）+ 山谷 + 篮子。
    expect(secondMessage).toContain('主标签：身份与归属')
    expect(secondMessage).toContain('角色：圆圆')
    expect(secondMessage).toContain('场景：山谷')
    expect(secondMessage).toContain('物件：篮子')
    expect(harness.repository.recentCalls).toEqual([5, 5])
  })

  it('灵感模式 regenerate：保留同一灵感与年龄带，附避免清单', async () => {
    const harness = createHarness({
      textResponses: [rawStoryJson(), rawStoryJson({ title: '再来一条红围巾' })],
    })
    const recorder = recordEvents(harness.service)

    const input = {
      ageBand: '8-9' as const,
      mode: 'inspiration' as const,
      inspiration: '一条红围巾',
    }
    const first = await harness.service.generate(input)
    await waitForTerminal(recorder, first.generationId)

    harness.repository.recentRows = [1, 2, 3, 4, 5].map(recentDigest)

    const second = await harness.service.generate({ ...input, regenerate: true })
    await waitForTerminal(recorder, second.generationId)

    const firstMessage = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(firstMessage).toContain('年龄带：8–9 岁')
    expect(firstMessage).toContain('模式：灵感')
    expect(firstMessage).toContain('灵感（原文）：一条红围巾')
    expect(firstMessage).not.toContain('避免清单')

    const secondMessage = harness.text.calls[1]?.messages[1]?.content ?? ''
    expect(secondMessage).toContain('年龄带：8–9 岁')
    expect(secondMessage).toContain('模式：换一篇（同一灵感）')
    expect(secondMessage).toContain('灵感（原文）：一条红围巾')
    expect(secondMessage).toContain('必须更换主角类型、场景、切入角度中的至少两项')
    expect(secondMessage).toContain('避免清单（最近 5 篇')
    expect(secondMessage).toContain('《旧故事5》')
    expect(secondMessage).not.toContain('创作种子')
    expect(harness.repository.recentCalls).toEqual([5])
  })

  it('重试沿用会话种子与避免清单，不重新抽或重查', async () => {
    const harness = createHarness({
      textResponses: [
        serviceError(ERROR_CODES.textApi, '网络错误'),
        rawStoryJson(makeSurpriseStory()),
      ],
      random: () => 0,
      recent: [1, 2, 3, 4, 5].map(recentDigest),
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      regenerate: true,
    })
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

    const firstMessage = harness.text.calls[0]?.messages[1]?.content ?? ''
    const retryMessage = harness.text.calls[1]?.messages[1]?.content ?? ''
    expect(retryMessage).toContain('主标签：勇气')
    expect(retryMessage).toContain('避免清单')
    expect(retryMessage).toContain('《旧故事1》')
    expect(firstMessage.split('\n')[0]).toBe(retryMessage.split('\n')[0])
    expect(harness.repository.recentCalls).toEqual([5])
  })

  it('regenerate=false 的灵感模式不查询最近故事、不附避免清单', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
      regenerate: false,
    })
    await waitForTerminal(recorder, generationId)

    const userMessage = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(userMessage).not.toContain('避免清单')
    expect(harness.repository.recentCalls).toEqual([])
  })
})
