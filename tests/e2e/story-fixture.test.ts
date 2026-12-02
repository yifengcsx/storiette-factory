import { describe, expect, it } from 'vitest'
import { countCjkHan } from '../../src/core/validation/cjk-count'
import { validateStory } from '../../src/core/validation/validate-story'
import type { Seed } from '../../src/core/seed/types'
import { EXPECTED_WORD_COUNT, SAMPLE_PARAGRAPHS, buildStory, pickSubTags } from './story-fixture'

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
})
