import { describe, expect, it } from 'vitest'
import { ANIMAL_CHARACTER_POOL, CHARACTER_POOL, HUMAN_CHARACTER_POOL } from '../seed/pools'
import { createHarness, rawStoryJson, recordEvents, waitForTerminal } from './test-support'

/**
 * v1.1 票 17：主角类型只过滤角色子池（spec §3）。
 *
 * 接缝取 `StoryService`：断言用户消息里的种子、入库记录的种子与
 * 「protagonistType 不落库」，而不是采样内部实现。
 */
describe('随机惊喜的主角类型（spec §3）', () => {
  it('human：种子角色来自人类子池，用户消息与入库记录一致', async () => {
    const harness = createHarness({
      random: () => 0.5,
      textResponses: [rawStoryJson({ main_tag: '勇气' })],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      preferredTags: ['勇气'],
      protagonistType: 'human',
    })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    const message = harness.text.calls[0]?.messages[1]?.content ?? ''
    const saved = harness.repository.inserts[0]?.story
    const character = saved?.seed?.character ?? ''

    expect(HUMAN_CHARACTER_POOL).toContain(character)
    expect(message).toContain(`- 角色：${character}`)
    expect(message).toContain('主标签：勇气')
    // spec §2：选了人类主角时，用户消息在模式行后带上主角类型行。
    expect(message).toContain('模式：随机惊喜\n主角类型：人类\n创作种子（必须使用）：')
    // 种子仍是纯采样结果，只有四项，不混入主角类型。
    expect(Object.keys(saved?.seed ?? {}).sort()).toEqual([
      'character',
      'mainTag',
      'object',
      'scene',
    ])
  })

  it('animal：种子角色来自动物子池', async () => {
    // rng=0.99 在 40 人并集里会落到末位人类；只有过滤动物子池才会得到动物。
    const harness = createHarness({
      random: () => 0.99,
      textResponses: [rawStoryJson({ main_tag: '勇气' })],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      preferredTags: ['勇气'],
      protagonistType: 'animal',
    })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    expect(ANIMAL_CHARACTER_POOL).toContain(harness.repository.inserts[0]?.story.seed?.character)
  })

  it('缺省与显式 any 等价：角色来自 40 人并集且不渲染主角类型行', async () => {
    const run = async (protagonistType?: 'any') => {
      const harness = createHarness({
        random: () => 0.5,
        textResponses: [rawStoryJson({ main_tag: '勇气' })],
      })
      const recorder = recordEvents(harness.service)
      const { generationId } = await harness.service.generate({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['勇气'],
        ...(protagonistType === undefined ? {} : { protagonistType }),
      })
      const terminal = await waitForTerminal(recorder, generationId)
      expect(terminal.type).toBe('done')
      return {
        seed: harness.repository.inserts[0]?.story.seed,
        message: harness.text.calls[0]?.messages[1]?.content ?? '',
      }
    }

    const omitted = await run()
    const explicit = await run('any')

    expect(omitted.seed).toEqual(explicit.seed)
    expect(CHARACTER_POOL).toContain(omitted.seed?.character)
    // 默认 any 不输出主角类型行，避免噪音（spec §2）。
    expect(omitted.message).not.toContain('主角类型')
    expect(explicit.message).not.toContain('主角类型')
  })

  it('不改变主题方向：选了方向时主标签仍来自所选', async () => {
    const harness = createHarness({
      random: () => 0.9,
      textResponses: [rawStoryJson({ main_tag: '好奇心' })],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      preferredTags: ['勇气', '好奇心'],
      protagonistType: 'human',
    })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    const message = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(message).toContain('主标签：好奇心')
    expect(message).toContain('倾向主题（尽量涉及，不强制）：勇气')
    expect(HUMAN_CHARACTER_POOL).toContain(harness.repository.inserts[0]?.story.seed?.character)
  })

  it('protagonistType 不落库：故事记录没有该字段', async () => {
    const harness = createHarness({
      random: () => 0.5,
      textResponses: [rawStoryJson({ main_tag: '勇气' })],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      preferredTags: ['勇气'],
      protagonistType: 'human',
    })
    await waitForTerminal(recorder, generationId)

    const saved = harness.repository.inserts[0]?.story
    expect(saved).toBeDefined()
    expect(Object.keys(saved ?? {})).not.toContain('protagonistType')
  })

  it('非法主角类型 → E_INVALID_INPUT，不建会话、不调文本', async () => {
    const harness = createHarness()

    await expect(
      harness.service.generate({
        ageBand: '6-7',
        mode: 'surprise',
        protagonistType: 'robot' as never,
      }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    expect(harness.text.calls).toHaveLength(0)
  })

  it('灵感模式忽略主角类型：用户消息不含种子与主角行，记录无种子', async () => {
    const harness = createHarness({ textResponses: [rawStoryJson()] })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
      protagonistType: 'human',
    })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    const message = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(message).toContain('灵感（原文）：一条红围巾')
    expect(message).not.toContain('- 角色：')
    expect(message).not.toContain('主角类型')
    expect(harness.repository.inserts[0]?.story.seed).toBeNull()
  })
})
