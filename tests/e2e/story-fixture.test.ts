import { describe, expect, it } from 'vitest'
import { countCjkHan } from '../../src/core/validation/cjk-count'
import { validateStory } from '../../src/core/validation/validate-story'
import type { Seed } from '../../src/core/seed/types'
import {
  EXPECTED_LONG_WORD_COUNT,
  EXPECTED_WORD_COUNT,
  LONG_PARAGRAPHS,
  SAMPLE_PARAGRAPHS,
  ageBandFromUserMessage,
  buildStory,
  parseSeedFromUserMessage,
  pickSubTags,
} from './story-fixture'

const SEED: Seed = {
  main_tag: '勇气',
  character: '小狐狸',
  scene: '雪夜森林',
  object: '灯笼',
}

function validate(mainTag: string, variant?: 'original' | 'regenerate') {
  const story = buildStory({ mainTag, ...(variant === undefined ? {} : { variant }) })
  return {
    story,
    result: validateStory({
      raw: JSON.stringify(story),
      ageBand: '6-7',
      mode: 'surprise',
      seed: { ...SEED, main_tag: mainTag },
    }),
  }
}

describe('E2E 故事夹具', () => {
  it('381 字样文落在 300–800 硬边界内', () => {
    expect(countCjkHan(SAMPLE_PARAGRAPHS.join(''))).toBe(EXPECTED_WORD_COUNT)
  })

  it('随机惊喜主标签为种子时通过硬校验', () => {
    const { story, result } = validate('勇气')
    expect(result.ok).toBe(true)
    expect(story.sub_tags).not.toContain('勇气')
  })

  it('种子主标签与辅标签池冲突时仍合法', () => {
    for (const mainTag of ['怕与安全感', '友谊', '善良', '身份与归属']) {
      const { story, result } = validate(mainTag)
      expect(result, mainTag).toMatchObject({ ok: true })
      expect(story.sub_tags.length).toBeGreaterThanOrEqual(1)
      expect(story.sub_tags.length).toBeLessThanOrEqual(3)
      expect(pickSubTags(mainTag)).not.toContain(mainTag)
    }
  })

  it('换一篇夹具同样通过硬校验', () => {
    const { result } = validate('友谊', 'regenerate')
    expect(result.ok).toBe(true)
  })

  it('三场景夹具（跳过路径）同样通过硬校验', () => {
    const story = buildStory({ mainTag: '友谊', sceneCount: 3 })
    const result = validateStory({
      raw: JSON.stringify(story),
      ageBand: '6-7',
      mode: 'surprise',
      seed: { ...SEED, main_tag: '友谊' },
    })
    expect(result.ok).toBe(true)
    expect(story.scenes).toHaveLength(3)
  })

  it('10–12 加长夹具 531 字，落在 500–900 硬边界内', () => {
    expect(countCjkHan(LONG_PARAGRAPHS.join(''))).toBe(EXPECTED_LONG_WORD_COUNT)
    expect(EXPECTED_LONG_WORD_COUNT).toBeGreaterThanOrEqual(500)
    expect(EXPECTED_LONG_WORD_COUNT).toBeLessThanOrEqual(900)
    expect(LONG_PARAGRAPHS.length).toBe(SAMPLE_PARAGRAPHS.length + 2)
  })

  it('8–9 夹具通过真实 validateStory 硬校验', () => {
    const story = buildStory({ mainTag: '勇气', ageBand: '8-9' })
    const result = validateStory({
      raw: JSON.stringify(story),
      ageBand: '8-9',
      mode: 'surprise',
      seed: { ...SEED, main_tag: '勇气' },
    })
    expect(result.ok).toBe(true)
  })

  it('10–12 加长夹具通过真实 validateStory 硬校验', () => {
    const story = buildStory({ mainTag: '勇气', ageBand: '10-12' })
    const result = validateStory({
      raw: JSON.stringify(story),
      ageBand: '10-12',
      mode: 'surprise',
      seed: { ...SEED, main_tag: '勇气' },
    })
    expect(result.ok).toBe(true)
    expect(story.paragraphs).toHaveLength(LONG_PARAGRAPHS.length)
  })

  it('381 字短夹具不能冒充 10–12：低于 500 字硬边界', () => {
    const story = buildStory({ mainTag: '勇气' })
    const result = validateStory({
      raw: JSON.stringify(story),
      ageBand: '10-12',
      mode: 'surprise',
      seed: { ...SEED, main_tag: '勇气' },
    })
    expect(result.ok).toBe(false)
    expect(result.ok ? [] : result.issues.map((issue) => issue.code)).toContain('WORD_COUNT_RANGE')
  })
})

describe('用户消息解析', () => {
  const message = [
    '年龄带：8–9 岁',
    '模式：随机惊喜',
    '创作种子（必须使用）：',
    '- 主标签：勇气',
    '- 角色：小乌龟',
    '- 场景：河边',
    '- 物件：风筝',
  ].join('\n')

  it('读出年龄带与四项种子', () => {
    expect(ageBandFromUserMessage(message)).toBe('8-9')
    expect(parseSeedFromUserMessage(message)).toEqual({
      mainTag: '勇气',
      character: '小乌龟',
      scene: '河边',
      object: '风筝',
    })
  })

  it('未识别的年龄带或缺失种子返回 null', () => {
    expect(ageBandFromUserMessage('年龄带：4–5 岁')).toBeNull()
    expect(parseSeedFromUserMessage('年龄带：6–7 岁')).toBeNull()
  })
})
