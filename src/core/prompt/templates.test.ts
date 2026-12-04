import { describe, expect, it } from 'vitest'
import type { CreativeSeed, StoryDigest } from '../contracts/types'
import { renderUserMessage, type RenderUserMessageInput } from './templates'

const SEED: CreativeSeed = {
  mainTag: '勇气',
  character: '小乌龟',
  scene: '河边',
  object: '风筝',
}

/** 选「人类」主角时的种子：角色来自人类子池（spec §3）。 */
const HUMAN_SEED: CreativeSeed = {
  mainTag: '勇气',
  character: '小满',
  scene: '雪地',
  object: '围巾',
}

const AVOID_ENTRIES: StoryDigest[] = [
  {
    title: '会发光的小石头',
    oneLiner: '小松鼠捡到发光石头又送回夜空',
    mainTag: '分享',
    endingForm: '物件式',
  },
  {
    title: '风筝飞走了',
    oneLiner: '小乌龟追着风筝跑过整条河岸',
    mainTag: '勇气',
    endingForm: '回归式',
  },
]

/** 06 §3.1 随机惊喜（种子换成本用例的值）。 */
const SURPRISE_MESSAGE = [
  '年龄带：6–7 岁',
  '模式：随机惊喜',
  '创作种子（必须使用）：',
  '- 主标签：勇气',
  '- 角色：小乌龟',
  '- 场景：河边',
  '- 物件：风筝',
  '请按创作宪法写一篇原创故事。只输出 JSON，不要输出代码围栏。',
].join('\n')

/** 06 §3.2 灵感。 */
const INSPIRATION_MESSAGE = [
  '年龄带：8–10 岁',
  '模式：灵感',
  '灵感（原文）：一只想学飞的小猪',
  '请围绕灵感写一篇原创故事。若灵感与适龄红线冲突，按红线降级改写并在 adaptation_note 说明；若灵感提到经典故事名，不复述原文，提炼其主题另写原创。标签按成品实际内容打。只输出 JSON，不要输出代码围栏。',
].join('\n')

/** 06 §3.3 换一篇（随机惊喜）。 */
const REGENERATE_SURPRISE_MESSAGE = [
  '年龄带：6–7 岁',
  '模式：换一篇（随机惊喜）',
  '创作种子（必须使用）：',
  '- 主标签：勇气',
  '- 角色：小乌龟',
  '- 场景：河边',
  '- 物件：风筝',
  '避免清单（最近 5 篇；不得复用其标题、主角设定、核心冲突与结局走向；主标签不得与最近一篇相同；ending_form 不得与最近一篇相同）：',
  '1. 《会发光的小石头》｜小松鼠捡到发光石头又送回夜空｜主标签：分享｜结局：物件式',
  '2. 《风筝飞走了》｜小乌龟追着风筝跑过整条河岸｜主标签：勇气｜结局：回归式',
  '请写一篇明显不同的新故事。只输出 JSON，不要输出代码围栏。',
].join('\n')

/** 06 §3.4 换一篇（同一灵感）。 */
const REGENERATE_INSPIRATION_MESSAGE = [
  '年龄带：8–10 岁',
  '模式：换一篇（同一灵感）',
  '灵感（原文）：一只想学飞的小猪',
  '要求：保留灵感主题与年龄带，但必须更换主角类型、场景、切入角度中的至少两项，并给出不同结局。',
  '避免清单（最近 5 篇；不得复用其标题、主角设定、核心冲突与结局走向；主标签不得与最近一篇相同，除非灵感明确指定；ending_form 不得与最近一篇相同）：',
  '1. 《会发光的小石头》｜小松鼠捡到发光石头又送回夜空｜主标签：分享｜结局：物件式',
  '2. 《风筝飞走了》｜小乌龟追着风筝跑过整条河岸｜主标签：勇气｜结局：回归式',
  '请写一篇明显不同的新故事。只输出 JSON，不要输出代码围栏。',
].join('\n')

function render(overrides: Partial<RenderUserMessageInput> = {}): string {
  return renderUserMessage({
    ageBand: '6-7',
    mode: 'surprise',
    seed: SEED,
    ...overrides,
  })
}

describe('随机惊喜模板', () => {
  it('逐字渲染年龄带、模式、种子四项与固定尾句', () => {
    expect(render()).toBe(SURPRISE_MESSAGE)
  })

  it('四种年龄带标签分别渲染，旧 8–10 仍可显示', () => {
    const labels = {
      '6-7': '6–7 岁',
      '8-9': '8–9 岁',
      '10-12': '10–12 岁',
      '8-10': '8–10 岁',
    } as const

    for (const [ageBand, label] of Object.entries(labels)) {
      expect(render({ ageBand: ageBand as keyof typeof labels })).toContain(`年龄带：${label}`)
    }
  })

  it('缺少种子时抛 RangeError，而不是渲染 undefined', () => {
    expect(() => render({ seed: undefined })).toThrow(RangeError)
  })
})

describe('随机惊喜的主题方向', () => {
  it('其余所选渲染为「倾向主题（尽量涉及，不强制）」行，主标签留在种子', () => {
    const message = render({ preferredTags: ['勇气', '好奇心', '分享'] })

    expect(message).toContain('主标签：勇气')
    expect(message).toContain('倾向主题（尽量涉及，不强制）：好奇心、分享')
  })

  it('8–9 显式选「失去」时逐字追加具体化支架（不写死亡）', () => {
    expect(render({ ageBand: '8-9', preferredTags: ['勇气', '失去'] })).toBe(
      [
        '年龄带：8–9 岁',
        '模式：随机惊喜',
        '创作种子（必须使用）：',
        '- 主标签：勇气',
        '- 角色：小乌龟',
        '- 场景：河边',
        '- 物件：风筝',
        '倾向主题（尽量涉及，不强制）：失去',
        '具体化支架（8–9·失去）：只写丢失心爱之物或宠物离开，不写死亡。',
        '请按创作宪法写一篇原创故事。只输出 JSON，不要输出代码围栏。',
      ].join('\n'),
    )
  })

  it('8–9 显式选「身份与归属」时追加转学第一天/新班级支架', () => {
    const message = render({ ageBand: '8-9', preferredTags: ['身份与归属'] })

    expect(message).toContain('具体化支架（8–9·身份与归属）：只写转学第一天、新班级等具体情境。')
  })

  it('只有 1 个所选时无其余标签，不追加倾向主题行', () => {
    expect(render({ preferredTags: ['勇气'] })).toBe(SURPRISE_MESSAGE)
  })

  it('6–7 与 10–12 不加具体化支架；8–9 无偏难方向也不加', () => {
    for (const ageBand of ['6-7', '10-12'] as const) {
      const message = render({ ageBand, preferredTags: ['失去', '身份与归属'] })
      expect(message, ageBand).toContain('倾向主题（尽量涉及，不强制）：失去、身份与归属')
      expect(message, ageBand).not.toContain('具体化支架')
    }

    expect(render({ ageBand: '8-9', preferredTags: ['勇气'] })).not.toContain('具体化支架')
  })

  it('带方向的换一篇移除「主标签不得与最近一篇相同」，其余去重句保留', () => {
    const message = render({
      regenerate: true,
      avoidList: AVOID_ENTRIES,
      preferredTags: ['勇气', '好奇心'],
    })

    expect(message).toContain('模式：换一篇（随机惊喜）')
    expect(message).toContain('倾向主题（尽量涉及，不强制）：好奇心')
    expect(message).toContain(
      '避免清单（最近 5 篇；不得复用其标题、主角设定、核心冲突与结局走向；ending_form 不得与最近一篇相同）：',
    )
    expect(message).not.toContain('主标签不得与最近一篇相同')
    expect(message).toContain('《风筝飞走了》')
  })

  it('无方向的换一篇避免清单保持原句（回归）', () => {
    expect(REGENERATE_SURPRISE_MESSAGE).toContain('主标签不得与最近一篇相同；')
  })

  it('灵感模式不渲染方向行或支架，即使调用方误传', () => {
    const message = render({
      mode: 'inspiration',
      inspiration: '雨天的伞',
      preferredTags: ['失去', '好奇心'],
    })

    expect(message).not.toContain('倾向主题')
    expect(message).not.toContain('具体化支架')
  })
})

describe('随机惊喜的主角类型', () => {
  it('human：模式行之后、创作种子之前逐字追加「主角类型：人类」', () => {
    expect(render({ seed: HUMAN_SEED, protagonistType: 'human' })).toBe(
      [
        '年龄带：6–7 岁',
        '模式：随机惊喜',
        '主角类型：人类',
        '创作种子（必须使用）：',
        '- 主标签：勇气',
        '- 角色：小满',
        '- 场景：雪地',
        '- 物件：围巾',
        '请按创作宪法写一篇原创故事。只输出 JSON，不要输出代码围栏。',
      ].join('\n'),
    )
  })

  it('animal：追加「主角类型：动物」', () => {
    const message = render({ protagonistType: 'animal' })

    expect(message).toContain('模式：随机惊喜\n主角类型：动物\n创作种子（必须使用）：')
    expect(message).toContain('- 角色：小乌龟')
  })

  it('默认 any 与省略都不追加主角类型行（不产生噪音）', () => {
    expect(render({ protagonistType: 'any' })).toBe(SURPRISE_MESSAGE)
    expect(render({ protagonistType: undefined })).toBe(SURPRISE_MESSAGE)
  })

  it('换一篇（随机惊喜）沿用主角类型行', () => {
    const message = render({
      regenerate: true,
      avoidList: AVOID_ENTRIES,
      protagonistType: 'animal',
    })

    expect(message).toContain('模式：换一篇（随机惊喜）\n主角类型：动物\n创作种子（必须使用）：')
  })

  it('灵感模式忽略主角类型，即使调用方误传', () => {
    const message = render({
      mode: 'inspiration',
      inspiration: '雨天的伞',
      protagonistType: 'human',
    })

    expect(message).not.toContain('主角类型')
  })
})

describe('灵感模板', () => {
  it('逐字渲染年龄带、灵感原文与固定尾句', () => {
    expect(render({ ageBand: '8-10', mode: 'inspiration', inspiration: '一只想学飞的小猪' })).toBe(
      INSPIRATION_MESSAGE,
    )
  })

  it('缺少灵感原文时抛 RangeError', () => {
    expect(() => render({ mode: 'inspiration', inspiration: undefined })).toThrow(RangeError)
    expect(() => render({ mode: 'inspiration', inspiration: '' })).toThrow(RangeError)
  })
})

describe('换一篇（随机惊喜）模板', () => {
  it('重新渲染种子并附编号避免清单', () => {
    expect(render({ regenerate: true, avoidList: AVOID_ENTRIES })).toBe(REGENERATE_SURPRISE_MESSAGE)
  })

  it('避免清单为空时整段省略，不留下空段落', () => {
    const message = render({ regenerate: true, avoidList: [] })

    expect(message).not.toContain('避免清单')
    expect(message).not.toContain('\n\n')
    expect(message).toBe(
      [
        '年龄带：6–7 岁',
        '模式：换一篇（随机惊喜）',
        '创作种子（必须使用）：',
        '- 主标签：勇气',
        '- 角色：小乌龟',
        '- 场景：河边',
        '- 物件：风筝',
        '请写一篇明显不同的新故事。只输出 JSON，不要输出代码围栏。',
      ].join('\n'),
    )
  })

  it('避免清单超过 5 条时只渲染前 5 条', () => {
    const many = Array.from({ length: 6 }, (_, index) => ({
      title: `第${index + 1}篇`,
      oneLiner: `梗概${index + 1}`,
      mainTag: '分享',
      endingForm: '物件式',
    }))

    const message = render({ regenerate: true, avoidList: many })

    expect(message.split('\n').filter((line) => /^\d+\. /.test(line))).toHaveLength(5)
    expect(message).not.toContain('第6篇')
  })
})

describe('换一篇（同一灵感）模板', () => {
  it('保留灵感原文并追加至少更换两项的约束与避免清单', () => {
    expect(
      render({
        ageBand: '8-10',
        mode: 'inspiration',
        inspiration: '一只想学飞的小猪',
        regenerate: true,
        avoidList: AVOID_ENTRIES,
      }),
    ).toBe(REGENERATE_INSPIRATION_MESSAGE)
  })

  it('避免清单为空时仍保留灵感与更换两项约束', () => {
    const message = render({
      mode: 'inspiration',
      inspiration: '一只想学飞的小猪',
      regenerate: true,
      avoidList: [],
    })

    expect(message).toContain('灵感（原文）：一只想学飞的小猪')
    expect(message).toContain(
      '要求：保留灵感主题与年龄带，但必须更换主角类型、场景、切入角度中的至少两项，并给出不同结局。',
    )
    expect(message).not.toContain('避免清单')
  })
})

describe('模式隔离', () => {
  it('灵感模式不渲染种子，即使调用方误传', () => {
    const message = render({ mode: 'inspiration', inspiration: '雨天的伞', seed: SEED })

    expect(message).not.toContain('创作种子')
    expect(message).not.toContain('主标签：勇气')
    expect(message).not.toContain('小乌龟')
  })

  it('随机惊喜模式不渲染灵感，即使调用方误传', () => {
    const message = render({ inspiration: '一只想学飞的小猪' })

    expect(message).not.toContain('灵感')
    expect(message).not.toContain('一只想学飞的小猪')
  })

  it('非换一篇不渲染避免清单，即使调用方误传', () => {
    expect(render({ avoidList: AVOID_ENTRIES })).not.toContain('避免清单')
    expect(
      render({ mode: 'inspiration', inspiration: '雨天的伞', avoidList: AVOID_ENTRIES }),
    ).not.toContain('避免清单')
  })
})

describe('失败重试模板', () => {
  it('原用户消息 + 06 §3.5 标题 + 逐条诊断', () => {
    const retried = render({
      diagnosis: [
        {
          code: 'WORD_COUNT_RANGE',
          path: 'paragraphs',
          message: '字数 264 字，低于硬边界 300（目标 350–550）。',
        },
        {
          code: 'MAIN_TAG_MISMATCH',
          path: 'main_tag',
          message: '与随机种子的主标签"勇气"不一致。',
        },
      ],
    })

    expect(retried).toBe(
      [
        SURPRISE_MESSAGE,
        [
          '年龄带 / 模式 / 创作种子或灵感：与上次相同',
          '上次输出未通过校验，请按以下诊断逐条修正后，重新输出完整 JSON（不要解释）：',
          '- [WORD_COUNT_RANGE] paragraphs：字数 264 字，低于硬边界 300（目标 350–550）。',
          '- [MAIN_TAG_MISMATCH] main_tag：与随机种子的主标签"勇气"不一致。',
        ].join('\n'),
      ].join('\n\n'),
    )
  })

  it('灵感模式重试保留灵感原文', () => {
    const retried = render({
      ageBand: '8-10',
      mode: 'inspiration',
      inspiration: '一只想学飞的小猪',
      diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
    })

    expect(retried.startsWith(INSPIRATION_MESSAGE)).toBe(true)
    expect(retried).toContain('灵感（原文）：一只想学飞的小猪')
  })

  it('换一篇重试保留避免清单', () => {
    const retried = render({
      regenerate: true,
      avoidList: AVOID_ENTRIES,
      diagnosis: [{ code: 'ENDING_FORM', message: '与最近一篇相同。' }],
    })

    expect(retried.startsWith(REGENERATE_SURPRISE_MESSAGE)).toBe(true)
    expect(retried).toContain('《风筝飞走了》')
  })

  it('JSON 解析失败时附原始输出前 500 字，普通校验失败不附', () => {
    const validationRetry = render({
      diagnosis: [{ code: 'TAG_UNKNOWN', path: 'main_tag', message: '不在 25 标签库。' }],
    })
    expect(validationRetry).not.toContain('原始输出')

    const parseRetry = render({
      diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
      rawOutputExcerpt: 'x'.repeat(600),
    })
    expect(parseRetry).toContain('原始输出（前 500 字）：')
    expect(parseRetry.endsWith('x'.repeat(500))).toBe(true)
    expect(parseRetry).not.toContain('x'.repeat(501))
  })

  it('诊断为空数组时不进入重试模板', () => {
    expect(render({ diagnosis: [] })).toBe(SURPRISE_MESSAGE)
  })
})

describe('渲染结果不含敏感信息', () => {
  it('五种模板都不含密钥、Authorization、请求头或图片 URL', () => {
    const messages = [
      render(),
      render({ mode: 'inspiration', inspiration: '一只想学飞的小猪' }),
      render({ regenerate: true, avoidList: AVOID_ENTRIES }),
      render({
        mode: 'inspiration',
        inspiration: '一只想学飞的小猪',
        regenerate: true,
        avoidList: AVOID_ENTRIES,
      }),
      render({
        diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
        rawOutputExcerpt: '{"title":"残缺',
      }),
    ]

    for (const message of messages) {
      expect(message).not.toContain('Authorization')
      expect(message).not.toContain('apiKey')
      expect(message).not.toContain('sk-')
      expect(message).not.toContain('Bearer')
      expect(message).not.toMatch(/https?:\/\//)
      expect(message).not.toContain('storiette-image://')
    }
  })
})
