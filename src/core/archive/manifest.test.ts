import { describe, expect, it } from 'vitest'
import { MANIFEST_FORMAT_VERSION, parseManifest, parseManifestStory } from './manifest'

/** spec §2.6 的合法故事条目；测试按需覆盖字段。 */
function manifestStory(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'story-a',
    created_at: '2026-12-02T10:00:00.000Z',
    age_band: '6-7',
    mode: 'surprise',
    inspiration: null,
    seed: { main_tag: '分享', character: '小松鼠', scene: '雪地', object: '围巾' },
    title: '雪地里的围巾',
    one_liner: '小松鼠把围巾送给朋友',
    paragraphs: ['小松鼠在雪地里走。', '它遇见小兔。'],
    visual_anchor: '一只戴红围巾的小松鼠',
    main_tag: '分享',
    sub_tags: ['好奇心'],
    ending_form: '物件式',
    word_count: 999,
    text_model: 'deepseek-v4-flash',
    image_model: 'wan2.7-image',
    prompt_version: '1',
    self_check: { scores: { ageFit: 5 }, weakest: '回味' },
    illustrations: [
      {
        scene_index: 0,
        after_paragraph: 1,
        description: '雪地里的松鼠',
        file: 'images/story-a/0.png',
      },
    ],
    ...overrides,
  }
}

function manifest(stories: unknown[] = [manifestStory()]): Record<string, unknown> {
  return {
    format_version: MANIFEST_FORMAT_VERSION,
    app: 'storiette-factory',
    app_version: '0.1.0',
    exported_at: '2026-12-02T12:00:00.000Z',
    stories,
  }
}

describe('parseManifest（spec §2.6 清单级校验）', () => {
  it('接受 format_version = 1 且 stories 为数组的清单', () => {
    const result = parseManifest(manifest())
    expect(result).toEqual({ ok: true, stories: [manifestStory()] })
  })

  it('format_version 缺失或非法 → format', () => {
    for (const value of [undefined, null, '1', 0, -1, 1.5, Number.NaN]) {
      const input = manifest()
      if (value === undefined) {
        delete input['format_version']
      } else {
        input['format_version'] = value
      }
      expect(parseManifest(input)).toEqual({ ok: false, error: 'format' })
    }
  })

  it('format_version > 1 → version', () => {
    expect(parseManifest({ ...manifest(), format_version: 2 })).toEqual({
      ok: false,
      error: 'version',
    })
  })

  it('stories 缺失或不是数组 → format', () => {
    expect(parseManifest({ ...manifest(), stories: undefined })).toEqual({
      ok: false,
      error: 'format',
    })
    expect(parseManifest({ ...manifest(), stories: {} })).toEqual({ ok: false, error: 'format' })
  })

  it('根不是对象 → format', () => {
    expect(parseManifest(null)).toEqual({ ok: false, error: 'format' })
    expect(parseManifest([])).toEqual({ ok: false, error: 'format' })
    expect(parseManifest('manifest.json')).toEqual({ ok: false, error: 'format' })
  })

  it('忽略未知的清单级字段', () => {
    expect(parseManifest({ ...manifest(), future_field: true }).ok).toBe(true)
  })
})

describe('preferred_tags（spec §4 方向字段）', () => {
  it('存在时必须是字符串数组，映射为 StoryRecord.preferredTags', () => {
    const result = parseManifestStory(manifestStory({ preferred_tags: ['勇气', '未来的方向'] }))

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.story.preferredTags).toEqual(['勇气', '未来的方向'])
    }
  })

  it('缺失或 null → preferredTags 为 null（旧包兼容）', () => {
    const missing = parseManifestStory(manifestStory())
    expect(missing.ok && missing.story.preferredTags).toBeNull()

    const explicitNull = parseManifestStory(manifestStory({ preferred_tags: null }))
    expect(explicitNull.ok && explicitNull.story.preferredTags).toBeNull()
  })

  it('形状非法 → 该篇失败并指向 preferred_tags', () => {
    for (const preferredTags of ['勇气', [1], [''], [null], { tag: '勇气' }]) {
      const result = parseManifestStory(manifestStory({ preferred_tags: preferredTags }))
      expect(result.ok, JSON.stringify(preferredTags)).toBe(false)
      if (!result.ok) {
        expect(result.reason).toContain('preferred_tags')
      }
    }
  })

  it('MANIFEST_FORMAT_VERSION 保持 1（新增可选字段，旧包可导入）', () => {
    expect(MANIFEST_FORMAT_VERSION).toBe(1)
  })
})

describe('新旧包互通（spec §4：格式版本保持 1、未知字段忽略）', () => {
  it('v1.0 旧包（app_version 1.0.0、无 preferred_tags、含 8–10）可读且方向为 null', () => {
    const oldStory = manifestStory({ age_band: '8-10' })

    expect(parseManifest({ ...manifest([oldStory]), app_version: '1.0.0' }).ok).toBe(true)
    const parsed = parseManifestStory(oldStory)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.story.ageBand).toBe('8-10')
      expect(parsed.story.preferredTags).toBeNull()
    }
  })

  it('v1.1 新包（10–12、方向、未来未知字段）在旧读法下保留已知字段并忽略未知字段', () => {
    const newStory = manifestStory({
      age_band: '10-12',
      preferred_tags: ['公平'],
      protagonist_type: 'human',
      future_story_field: { nested: true },
    })

    expect(parseManifest({ ...manifest([newStory]), future_top_level: 'ignored' }).ok).toBe(true)
    const parsed = parseManifestStory(newStory)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.story.ageBand).toBe('10-12')
      expect(parsed.story.preferredTags).toEqual(['公平'])
      expect(Object.keys(parsed.story)).not.toContain('protagonist_type')
      expect(Object.keys(parsed.story)).not.toContain('future_story_field')
    }
    expect(MANIFEST_FORMAT_VERSION).toBe(1)
  })
})

describe('parseManifestStory（必需字段与形状）', () => {
  it('映射为 StoryRecord 并重算 word_count（忽略清单值 999）', () => {
    const result = parseManifestStory(manifestStory())

    expect(result.ok).toBe(true)
    if (!result.ok) {
      throw new Error(result.reason)
    }
    expect(result.story).toEqual({
      id: 'story-a',
      createdAt: '2026-12-02T10:00:00.000Z',
      ageBand: '6-7',
      mode: 'surprise',
      inspiration: null,
      seed: { mainTag: '分享', character: '小松鼠', scene: '雪地', object: '围巾' },
      title: '雪地里的围巾',
      oneLiner: '小松鼠把围巾送给朋友',
      paragraphs: ['小松鼠在雪地里走。', '它遇见小兔。'],
      visualAnchor: '一只戴红围巾的小松鼠',
      mainTag: '分享',
      subTags: ['好奇心'],
      endingForm: '物件式',
      wordCount: 13,
      preferredTags: null,
      textModel: 'deepseek-v4-flash',
      imageModel: 'wan2.7-image',
      promptVersion: '1',
      selfCheck: { scores: { ageFit: 5 }, weakest: '回味' },
    })
    expect(result.illustrations).toEqual([
      { sceneIndex: 0, afterParagraph: 1, description: '雪地里的松鼠', fileName: '0.png' },
    ])
  })

  it('inspiration 与 seed 缺失时落为 null', () => {
    const input = manifestStory()
    delete input['inspiration']
    delete input['seed']

    const result = parseManifestStory(input)
    expect(result.ok && result.story.inspiration).toBeNull()
    expect(result.ok && result.story.seed).toBeNull()
  })

  it('未知字段忽略，不进入 StoryRecord', () => {
    const result = parseManifestStory(manifestStory({ future_field: { nested: true } }))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect('future_field' in result.story).toBe(false)
    }
  })

  it.each(['id', 'created_at', 'title', 'one_liner', 'paragraphs', 'self_check', 'illustrations'])(
    '缺少必需字段 %s → 该篇失败并给出原因',
    (field) => {
      const input = manifestStory()
      delete input[field]

      const result = parseManifestStory(input)
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.reason).toContain(field)
      }
    },
  )

  it('插图为空数组 → 该篇失败', () => {
    const result = parseManifestStory(manifestStory({ illustrations: [] }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toContain('插图')
    }
  })

  it('插图条目缺 file 或 file 越界/越出 story 目录 → 该篇失败', () => {
    for (const file of [
      undefined,
      'images/story-a/../../evil.png',
      '/abs/0.png',
      'images/story-b/0.png',
      'images/story-a/sub/0.png',
      'images/story-a/..',
    ]) {
      const illustration = { scene_index: 0, after_paragraph: 1, description: '雪地', file }
      const result = parseManifestStory(manifestStory({ illustrations: [illustration] }))
      expect(result.ok).toBe(false)
    }
  })

  it('scene_index 重复或非整数 → 该篇失败', () => {
    const duplicate = [
      { scene_index: 0, after_paragraph: 1, description: 'a', file: 'images/story-a/0.png' },
      { scene_index: 0, after_paragraph: 2, description: 'b', file: 'images/story-a/1.png' },
    ]
    expect(parseManifestStory(manifestStory({ illustrations: duplicate })).ok).toBe(false)

    const fractional = [
      { scene_index: 0.5, after_paragraph: 1, description: 'a', file: 'images/story-a/0.png' },
    ]
    expect(parseManifestStory(manifestStory({ illustrations: fractional })).ok).toBe(false)
  })

  it('after_paragraph 重复 → 该篇失败（与 schema UNIQUE 对齐）', () => {
    const duplicate = [
      { scene_index: 0, after_paragraph: 1, description: 'a', file: 'images/story-a/0.png' },
      { scene_index: 1, after_paragraph: 1, description: 'b', file: 'images/story-a/1.png' },
    ]
    expect(parseManifestStory(manifestStory({ illustrations: duplicate })).ok).toBe(false)
  })

  it('self_check 不是对象 → 该篇失败', () => {
    expect(parseManifestStory(manifestStory({ self_check: 'ok' })).ok).toBe(false)
    expect(parseManifestStory(manifestStory({ self_check: [] })).ok).toBe(false)
  })

  it('非当前枚举的标签与结局只校验类型，可导入', () => {
    const result = parseManifestStory(
      manifestStory({ main_tag: '未来的主题', sub_tags: [], ending_form: '未来式' }),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.story.mainTag).toBe('未来的主题')
      expect(result.story.endingForm).toBe('未来式')
    }
  })

  it('main_tag / ending_form 非字符串或空串 → 该篇失败', () => {
    for (const overrides of [
      { main_tag: '' },
      { main_tag: 3 },
      { ending_form: '  ' },
      { ending_form: null },
      { sub_tags: '好奇心' },
      { sub_tags: [''] },
    ]) {
      expect(parseManifestStory(manifestStory(overrides)).ok).toBe(false)
    }
  })

  it('story id 含路径成分 → 该篇失败', () => {
    expect(parseManifestStory(manifestStory({ id: '../evil' })).ok).toBe(false)
    expect(parseManifestStory(manifestStory({ id: 'a/b' })).ok).toBe(false)
  })

  it('age_band 接受 6-7 / 8-9 / 10-12 / 8-10 四值', () => {
    for (const ageBand of ['6-7', '8-9', '10-12', '8-10'] as const) {
      const result = parseManifestStory(manifestStory({ age_band: ageBand }))
      expect(result.ok, ageBand).toBe(true)
      if (result.ok) {
        expect(result.story.ageBand).toBe(ageBand)
      }
    }
  })

  it('age_band / mode 非法 → 该篇失败', () => {
    expect(parseManifestStory(manifestStory({ age_band: '9-12' })).ok).toBe(false)
    expect(parseManifestStory(manifestStory({ mode: 'other' })).ok).toBe(false)
  })

  it('seed 形状残缺 → 该篇失败', () => {
    expect(parseManifestStory(manifestStory({ seed: { main_tag: '分享' } })).ok).toBe(false)
  })
})
