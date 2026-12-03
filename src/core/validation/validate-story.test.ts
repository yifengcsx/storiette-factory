import { describe, expect, it } from 'vitest'
import type { AgeBand } from '../contracts/types'
import { BANNED_NAMES } from '../rules/banned-names'
import { ENDING_FORMS } from '../rules/endings'
import { THEME_TAGS } from '../rules/tags'
import type { Seed } from '../seed/types'
import type { RawStoryOutput, SoftWarning, ValidationIssue, ValidationResult } from './types'
import { validateStory } from './validate-story'

/**
 * 测试夹具：用 11 个汉字的固定句按算术拼出精确字数，
 * 不从 `countCjkHan` 反推期望值（该函数在 cjk-count.test.ts 独立锁定）。
 */
const FILLER = '小松鼠把围巾挂在树枝上，'
const FILLER_BARE = '小松鼠把围巾挂在树枝上'
const FILLER_HAN = 11

function hanText(count: number): string {
  const repeats = Math.floor(count / FILLER_HAN)
  const remainder = count % FILLER_HAN
  return `${FILLER.repeat(repeats)}${FILLER_BARE.slice(0, remainder)}。`
}

function makeParagraphs(totalHan: number, paragraphCount = 6): string[] {
  const paragraphs: string[] = []
  let remaining = totalHan

  for (let index = 0; index < paragraphCount; index += 1) {
    const share = Math.floor(remaining / (paragraphCount - index))
    paragraphs.push(hanText(share))
    remaining -= share
  }

  return paragraphs
}

const SCENE_DESCRIPTION_ONE =
  '小松鼠蹲在树枝上，两只前爪捧住红围巾，眼睛睁得圆圆的。傍晚的森林里，暖黄的光从叶缝里落下来，照在围巾的流苏上，像撒了一层金粉。'
const SCENE_DESCRIPTION_TWO =
  '风从山谷那边吹过来，围巾一下子飘到半空。小松鼠追着围巾跑过三棵大树，最后停在一块长满青苔的石头旁边，鼻尖上落了一滴凉凉的雨。'

function makeStory(overrides: Record<string, unknown> = {}, totalHan = 400): RawStoryOutput {
  return {
    title: '会跳的围巾',
    one_liner: '小松鼠捡到一条会跳的围巾，想把它挂回树枝，最后发现是风在捣乱。',
    paragraphs: makeParagraphs(totalHan),
    visual_anchor: '小松鼠：橙色皮毛、白色肚皮、蓝色小背包；场景：傍晚森林，暖黄光线',
    main_tag: '分享',
    sub_tags: ['好奇心', '友谊'],
    ending_form: '物件式',
    scenes: [
      { after_paragraph: 2, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 5, description: SCENE_DESCRIPTION_TWO },
    ],
    self_check: {
      scores: { age_fit: 5, aftertaste: 4, childlike_language: 4, structure: 5 },
      weakest: '第三段的动作略平，可以再加一个细节。',
      resemblance: '无',
      adaptation_note: '无',
    },
    ...overrides,
  } as RawStoryOutput
}

function makeSelfCheck(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    scores: { age_fit: 5, aftertaste: 4, childlike_language: 4, structure: 5 },
    weakest: '第三段的动作略平，可以再加一个细节。',
    resemblance: '无',
    adaptation_note: '无',
    ...overrides,
  }
}

function makeSentenceParagraphs(
  sentenceHan: number,
  sentencesPerParagraph: number,
  paragraphCount: number,
): string[] {
  return Array.from({ length: paragraphCount }, () =>
    Array.from({ length: sentencesPerParagraph }, () => hanText(sentenceHan)).join(''),
  )
}

function warningCodes(result: ValidationResult): string[] {
  return expectPass(result).warnings.map((warning) => warning.code)
}

function run(story: RawStoryOutput, ageBand: AgeBand = '6-7'): ValidationResult {
  return validateStory({ raw: JSON.stringify(story), ageBand, mode: 'inspiration' })
}

function runSurprise(
  story: RawStoryOutput,
  seed: Seed,
  ageBand: AgeBand = '6-7',
): ValidationResult {
  return validateStory({ raw: JSON.stringify(story), ageBand, mode: 'surprise', seed })
}

function expectFailure(result: ValidationResult): readonly ValidationIssue[] {
  if (result.ok) {
    throw new Error(`预期校验失败，实际通过；warnings=${JSON.stringify(result.warnings)}`)
  }
  return result.issues
}

function expectPass(result: ValidationResult): {
  readonly ok: true
  readonly warnings: readonly SoftWarning[]
} {
  if (!result.ok) {
    throw new Error(`预期校验通过，实际失败；issues=${JSON.stringify(result.issues)}`)
  }
  return result
}

function issueCodes(issues: readonly ValidationIssue[]): Array<string | undefined> {
  return issues.map((issue) => issue.code)
}

describe('规则常量数量锁定', () => {
  it('25 标签 / 8 结局 / 20 禁用专名', () => {
    expect(THEME_TAGS).toHaveLength(25)
    expect(ENDING_FORMS).toHaveLength(8)
    expect(BANNED_NAMES).toHaveLength(20)
  })
})

describe('① JSON 解析', () => {
  it('带围栏的合法故事通过', () => {
    const raw = `\`\`\`json\n${JSON.stringify(makeStory())}\n\`\`\``
    expectPass(validateStory({ raw, ageBand: '6-7', mode: 'inspiration' }))
  })

  it('纯文本失败且只报 JSON_PARSE', () => {
    const issues = expectFailure(
      validateStory({ raw: '这不是 JSON。', ageBand: '6-7', mode: 'inspiration' }),
    )

    expect(issueCodes(issues)).toEqual(['JSON_PARSE'])
  })
})

describe('② 必填字段与类型', () => {
  it('完整合法的 fixture 通过', () => {
    expectPass(run(makeStory()))
  })

  it('缺失或错误的顶层字段逐项报告', () => {
    const issues = expectFailure(
      run(makeStory({ title: 42, one_liner: undefined, visual_anchor: '   ' })),
    )

    expect(issueCodes(issues)).toEqual([
      'TITLE_INVALID',
      'ONE_LINER_INVALID',
      'VISUAL_ANCHOR_INVALID',
    ])
    expect(issues.map((issue) => issue.path)).toEqual(['title', 'one_liner', 'visual_anchor'])
  })

  it('paragraphs 不是数组时失败', () => {
    const issues = expectFailure(run(makeStory({ paragraphs: '一段话' })))
    expect(issueCodes(issues)).toEqual(['PARAGRAPHS_INVALID'])
  })

  it('paragraphs 2 段或 13 段均失败，同时保留逐段诊断', () => {
    const two = expectFailure(run(makeStory({ paragraphs: makeParagraphs(400, 2) })))
    expect(issueCodes(two)).toEqual(['PARAGRAPH_COUNT'])

    const thirteen = expectFailure(run(makeStory({ paragraphs: makeParagraphs(400, 13) })))
    expect(issueCodes(thirteen)).toEqual(['PARAGRAPH_COUNT'])

    const paragraphs = makeParagraphs(400)
    paragraphs[2] = ''
    const empty = expectFailure(run(makeStory({ paragraphs })))
    expect(issueCodes(empty)).toEqual(['PARAGRAPH_INVALID'])
    expect(empty[0].path).toBe('paragraphs[2]')
  })

  it('main_tag 为空字符串时失败', () => {
    expect(issueCodes(expectFailure(run(makeStory({ main_tag: '   ' }))))).toEqual([
      'MAIN_TAG_INVALID',
    ])
  })

  it('sub_tags 非数组、空、4 个、含非字符串均失败', () => {
    expect(issueCodes(expectFailure(run(makeStory({ sub_tags: '好奇心' }))))).toEqual([
      'SUB_TAGS_INVALID',
    ])
    expect(issueCodes(expectFailure(run(makeStory({ sub_tags: [] }))))).toEqual(['SUB_TAG_COUNT'])
    expect(
      issueCodes(expectFailure(run(makeStory({ sub_tags: ['好奇心', '友谊', '成长', '诚实'] })))),
    ).toEqual(['SUB_TAG_COUNT'])
    expect(issueCodes(expectFailure(run(makeStory({ sub_tags: ['好奇心', 42] }))))).toEqual([
      'SUB_TAG_INVALID',
    ])
  })

  it('ending_form 必须在八种枚举内', () => {
    expect(issueCodes(expectFailure(run(makeStory({ ending_form: '圆满式' }))))).toEqual([
      'ENDING_FORM_INVALID',
    ])
    expect(issueCodes(expectFailure(run(makeStory({ ending_form: undefined }))))).toEqual([
      'ENDING_FORM_INVALID',
    ])
  })

  it('scenes 非数组、数量 1/5、元素非对象、字段类型错误均失败', () => {
    expect(issueCodes(expectFailure(run(makeStory({ scenes: {} }))))).toEqual(['SCENES_INVALID'])
    expect(issueCodes(expectFailure(run(makeStory({ scenes: [] }))))).toEqual(['SCENE_COUNT'])

    const five = [
      { after_paragraph: 1, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 2, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 3, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 4, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 5, description: SCENE_DESCRIPTION_ONE },
    ]
    expect(issueCodes(expectFailure(run(makeStory({ scenes: five }))))).toEqual(['SCENE_COUNT'])

    expect(
      issueCodes(
        expectFailure(
          run(
            makeStory({
              scenes: ['第一张', { after_paragraph: 5, description: SCENE_DESCRIPTION_TWO }],
            }),
          ),
        ),
      ),
    ).toEqual(['SCENE_INVALID'])

    const nonInteger = [
      { after_paragraph: 2.5, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 5, description: SCENE_DESCRIPTION_TWO },
    ]
    expect(issueCodes(expectFailure(run(makeStory({ scenes: nonInteger }))))).toEqual([
      'SCENE_AFTER_PARAGRAPH_INVALID',
    ])

    const emptyDescription = [
      { after_paragraph: 2, description: '' },
      { after_paragraph: 5, description: SCENE_DESCRIPTION_TWO },
    ]
    const emptyIssues = expectFailure(run(makeStory({ scenes: emptyDescription })))
    expect(issueCodes(emptyIssues)).toEqual(['SCENE_DESCRIPTION_INVALID'])
    expect(emptyIssues[0].path).toBe('scenes[0].description')
  })

  it('self_check 不是对象时失败', () => {
    expect(issueCodes(expectFailure(run(makeStory({ self_check: '无' }))))).toEqual([
      'SELF_CHECK_INVALID',
    ])
  })
})

describe('③ 字数按年龄带硬边界', () => {
  it('6–7：299 失败、300 通过、600 通过、601 失败', () => {
    const tooFew = expectFailure(run(makeStory({}, 299), '6-7'))
    expect(issueCodes(tooFew)).toEqual(['WORD_COUNT_RANGE'])
    expect(tooFew[0].path).toBe('paragraphs')
    expect(tooFew[0].detail).toBe(299)
    expect(tooFew[0].message).toBe('字数 299 字，低于硬边界 300–600（目标 350–550）。')

    expectPass(run(makeStory({}, 300), '6-7'))
    expectPass(run(makeStory({}, 600), '6-7'))

    const tooMany = expectFailure(run(makeStory({}, 601), '6-7'))
    expect(issueCodes(tooMany)).toEqual(['WORD_COUNT_RANGE'])
    expect(tooMany[0].detail).toBe(601)
    expect(tooMany[0].message).toBe('字数 601 字，高于硬边界 300–600（目标 350–550）。')
  })

  it('8–9：299 失败、300 通过、650 通过、651 失败', () => {
    expect(issueCodes(expectFailure(run(makeStory({}, 299), '8-9')))).toEqual([
      'WORD_COUNT_RANGE',
    ])

    expectPass(run(makeStory({}, 300), '8-9'))
    expectPass(run(makeStory({}, 650), '8-9'))

    const tooMany = expectFailure(run(makeStory({}, 651), '8-9'))
    expect(issueCodes(tooMany)).toEqual(['WORD_COUNT_RANGE'])
    expect(tooMany[0].message).toBe('字数 651 字，高于硬边界 300–650（目标 400–600）。')
  })

  it('10–12：499 失败、500 通过、900 通过、901 失败', () => {
    const tooFew = expectFailure(run(makeStory({}, 499), '10-12'))
    expect(issueCodes(tooFew)).toEqual(['WORD_COUNT_RANGE'])
    expect(tooFew[0].message).toBe('字数 499 字，低于硬边界 500–900（目标 600–850）。')

    expectPass(run(makeStory({}, 500), '10-12'))
    expectPass(run(makeStory({}, 900), '10-12'))

    const tooMany = expectFailure(run(makeStory({}, 901), '10-12'))
    expect(issueCodes(tooMany)).toEqual(['WORD_COUNT_RANGE'])
    expect(tooMany[0].detail).toBe(901)
  })

  it('旧 8–10 故事按旧硬边界 300–800 校验（只读兼容）', () => {
    expectPass(run(makeStory({}, 300), '8-10'))
    expectPass(run(makeStory({}, 800), '8-10'))
    expect(issueCodes(expectFailure(run(makeStory({}, 299), '8-10')))).toEqual([
      'WORD_COUNT_RANGE',
    ])
    expect(issueCodes(expectFailure(run(makeStory({}, 801), '8-10')))).toEqual([
      'WORD_COUNT_RANGE',
    ])
  })

  it('含标点、数字、拉丁字母的正文只数汉字', () => {
    const paragraphs = makeParagraphs(300)
    paragraphs[0] += 'ABC 123，。！？'
    expectPass(run(makeStory({ paragraphs })))
  })
})

describe('④ 标签', () => {
  it('主标签不在 25 库时失败', () => {
    const issues = expectFailure(run(makeStory({ main_tag: '勇敢' })))

    expect(issueCodes(issues)).toEqual(['TAG_UNKNOWN'])
    expect(issues[0].path).toBe('main_tag')
  })

  it('辅标签不在 25 库时失败', () => {
    const issues = expectFailure(run(makeStory({ sub_tags: ['好奇心', '勇敢'] })))

    expect(issueCodes(issues)).toEqual(['TAG_UNKNOWN'])
    expect(issues[0].path).toBe('sub_tags[1]')
  })

  it('辅标签重复时失败', () => {
    const issues = expectFailure(run(makeStory({ sub_tags: ['好奇心', '好奇心'] })))

    expect(issueCodes(issues)).toEqual(['TAG_DUPLICATE'])
    expect(issues[0].path).toBe('sub_tags[1]')
  })

  it('主标签出现在辅标签中时失败', () => {
    const issues = expectFailure(run(makeStory({ sub_tags: ['分享', '好奇心'] })))

    expect(issueCodes(issues)).toEqual(['TAG_MAIN_IN_SUB_TAGS'])
    expect(issues[0].path).toBe('sub_tags[0]')
  })

  it('1 主 1 辅与 1 主 3 辅均通过', () => {
    expectPass(run(makeStory({ sub_tags: ['好奇心'] })))
    expectPass(run(makeStory({ sub_tags: ['好奇心', '友谊', '成长'] })))
  })
})

describe('⑤ 场景', () => {
  it('after_paragraph 为 0 或超出段落数时失败', () => {
    const zero = expectFailure(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 0, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 5, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )
    expect(issueCodes(zero)).toEqual(['SCENE_RANGE'])
    expect(zero[0].path).toBe('scenes[0].after_paragraph')

    const beyond = expectFailure(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 2, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 7, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )
    expect(issueCodes(beyond)).toEqual(['SCENE_RANGE'])
    expect(beyond[0].path).toBe('scenes[1].after_paragraph')
  })

  it('after_paragraph 非严格递增或重复时失败', () => {
    const duplicate = expectFailure(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 4, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 4, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )
    expect(issueCodes(duplicate)).toEqual(['SCENE_ORDER'])
    expect(duplicate[0].path).toBe('scenes[1].after_paragraph')

    const decreasing = expectFailure(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 4, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 2, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )
    expect(issueCodes(decreasing)).toEqual(['SCENE_ORDER'])

    const nonMonotonic = expectFailure(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 1, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 3, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 2, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )
    expect(issueCodes(nonMonotonic)).toEqual(['SCENE_ORDER'])
    expect(nonMonotonic[0].path).toBe('scenes[2].after_paragraph')
  })

  it('2–4 张严格递增且末图可锚在末段后时通过', () => {
    expectPass(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 1, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 6, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )

    expectPass(
      run(
        makeStory({
          scenes: [
            { after_paragraph: 1, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 2, description: SCENE_DESCRIPTION_TWO },
            { after_paragraph: 4, description: SCENE_DESCRIPTION_ONE },
            { after_paragraph: 6, description: SCENE_DESCRIPTION_TWO },
          ],
        }),
      ),
    )
  })
})

describe('⑥ 自检', () => {
  it.each(['age_fit', 'aftertaste', 'childlike_language', 'structure'])(
    '%s 低于 4 分时失败',
    (key) => {
      const scores = { age_fit: 5, aftertaste: 4, childlike_language: 4, structure: 5, [key]: 3 }
      const issues = expectFailure(run(makeStory({ self_check: makeSelfCheck({ scores }) })))

      expect(issueCodes(issues)).toEqual(['SELF_CHECK_SCORE_TOO_LOW'])
      expect(issues[0].path).toBe(`self_check.scores.${key}`)
    },
  )

  it('缺分数键、非整数、越界均失败', () => {
    const missingKey = expectFailure(
      run(
        makeStory({
          self_check: makeSelfCheck({
            scores: { age_fit: 5, childlike_language: 4, structure: 5 },
          }),
        }),
      ),
    )
    expect(issueCodes(missingKey)).toEqual(['SELF_CHECK_SCORE_INVALID'])
    expect(missingKey[0].path).toBe('self_check.scores.aftertaste')

    const nonInteger = expectFailure(
      run(
        makeStory({
          self_check: makeSelfCheck({
            scores: { age_fit: 5, aftertaste: 4.5, childlike_language: 4, structure: 5 },
          }),
        }),
      ),
    )
    expect(issueCodes(nonInteger)).toEqual(['SELF_CHECK_SCORE_INVALID'])

    for (const score of [0, 6]) {
      const outOfRange = expectFailure(
        run(
          makeStory({
            self_check: makeSelfCheck({
              scores: { age_fit: score, aftertaste: 4, childlike_language: 4, structure: 5 },
            }),
          }),
        ),
      )
      expect(issueCodes(outOfRange)).toEqual(['SELF_CHECK_SCORE_INVALID'])
    }
  })

  it('resemblance 不是「无」时失败', () => {
    const issues = expectFailure(
      run(makeStory({ self_check: makeSelfCheck({ resemblance: '《灰姑娘》' }) })),
    )

    expect(issueCodes(issues)).toEqual(['SELF_CHECK_RESEMBLANCE_NOT_NONE'])
    expect(issues[0].path).toBe('self_check.resemblance')
  })

  it('weakest / adaptation_note 为空或缺失时失败', () => {
    const emptyWeakest = expectFailure(
      run(makeStory({ self_check: makeSelfCheck({ weakest: '   ' }) })),
    )
    expect(issueCodes(emptyWeakest)).toEqual(['SELF_CHECK_TEXT_INVALID'])
    expect(emptyWeakest[0].path).toBe('self_check.weakest')

    const missingNote = makeSelfCheck()
    delete missingNote.adaptation_note
    const missing = expectFailure(run(makeStory({ self_check: missingNote })))
    expect(issueCodes(missing)).toEqual(['SELF_CHECK_TEXT_INVALID'])
    expect(missing[0].path).toBe('self_check.adaptation_note')
  })

  it('四维均 ≥4 且文本非空时通过', () => {
    expectPass(run(makeStory()))
  })
})

describe('⑦ 禁用句式', () => {
  it.each(['这个故事告诉我们', '这个故事教会我们', '我们应该'])(
    '叙事文本命中「%s」时失败',
    (phrase) => {
      const paragraphs = makeParagraphs(400)
      paragraphs[3] += `${phrase}。`
      const issues = expectFailure(run(makeStory({ paragraphs })))

      expect(issueCodes(issues)).toEqual(['BANNED_PHRASE'])
      expect(issues[0].path).toBe('paragraphs[3]')
      expect(issues[0].message).toContain(phrase)
    },
  )

  it.each(['「」', '『』', '“”', '‘’'])('%s 引号内的叙事句式不失败', (quotes) => {
    const [open, close] = Array.from(quotes)
    const paragraphs = makeParagraphs(400)
    paragraphs[0] += `小松鼠说：${open}我们应该早点回家。${close}`
    expectPass(run(makeStory({ paragraphs })))
  })

  it('引号外的三个句式仍失败，引号内不豁免全文匹配的「小朋友们要」', () => {
    const outside = makeParagraphs(400)
    outside[1] += '我们应该轻一点。'
    expect(issueCodes(expectFailure(run(makeStory({ paragraphs: outside }))))).toEqual([
      'BANNED_PHRASE',
    ])

    const inside = makeParagraphs(400)
    inside[2] += '小松鼠说：「小朋友们要早点回家。」'
    const insideIssues = expectFailure(run(makeStory({ paragraphs: inside })))
    expect(issueCodes(insideIssues)).toEqual(['BANNED_PHRASE'])
    expect(insideIssues[0].path).toBe('paragraphs[2]')
    expect(insideIssues[0].message).toContain('小朋友们要')
  })

  it('「小朋友们要」在引号外也失败', () => {
    const paragraphs = makeParagraphs(400)
    paragraphs[4] += '小朋友们要乖乖排队。'
    expect(issueCodes(expectFailure(run(makeStory({ paragraphs }))))).toEqual(['BANNED_PHRASE'])
  })
})

describe('⑧ 禁用专名', () => {
  it.each([...BANNED_NAMES])('标题中出现「%s」时失败并定位到 title', (name) => {
    const issues = expectFailure(run(makeStory({ title: `会跳的围巾${name}` })))

    expect(issueCodes(issues)).toEqual(['BANNED_NAME'])
    expect(issues[0].path).toBe('title')
    expect(issues[0].detail).toBe(name)
  })

  it('向五个字段分别注入「白雪公主」时 path 精确到字段', () => {
    const paragraphs = makeParagraphs(400)
    paragraphs[2] += '白雪公主来了。'
    const scenes = [
      { after_paragraph: 2, description: SCENE_DESCRIPTION_ONE },
      { after_paragraph: 5, description: `${SCENE_DESCRIPTION_TWO}白雪公主走过。` },
    ]

    const cases: Array<{ story: RawStoryOutput; path: string }> = [
      { story: makeStory({ title: '白雪公主的围巾' }), path: 'title' },
      {
        story: makeStory({
          one_liner: '小松鼠捡到白雪公主的围巾，想挂回树枝，最后发现是风在捣乱。',
        }),
        path: 'one_liner',
      },
      {
        story: makeStory({ visual_anchor: '白雪公主：橙色皮毛、白色肚皮；场景：傍晚森林' }),
        path: 'visual_anchor',
      },
      { story: makeStory({ paragraphs }), path: 'paragraphs[2]' },
      { story: makeStory({ scenes }), path: 'scenes[1].description' },
    ]

    for (const { story, path } of cases) {
      const issues = expectFailure(run(story))
      expect(issueCodes(issues), path).toEqual(['BANNED_NAME'])
      expect(issues[0].path, path).toBe(path)
    }
  })

  it('无禁用专名时通过', () => {
    expectPass(run(makeStory()))
  })
})

describe('⑨ 模式一致性', () => {
  const seed: Seed = {
    main_tag: '分享',
    character: '小松鼠',
    scene: '春日森林',
    object: '围巾',
  }

  it('随机惊喜模式主标签与种子一致时通过', () => {
    expectPass(runSurprise(makeStory(), seed))
  })

  it('随机惊喜模式主标签与种子不一致时失败', () => {
    const issues = expectFailure(runSurprise(makeStory(), { ...seed, main_tag: '机智' }))

    expect(issueCodes(issues)).toEqual(['MODE_TAG_MISMATCH'])
    expect(issues[0].path).toBe('main_tag')
    expect(issues[0].message).toContain('机智')
  })

  it('灵感模式跳过模式一致性检查', () => {
    expectPass(run(makeStory()))
  })
})
describe('软提示', () => {
  it('标题超过 15 字只记录软提示', () => {
    const tooLong = expectPass(
      run(makeStory({ title: '一二三四五六七八九十一二三四五六' })),
    ).warnings
    expect(tooLong).toContainEqual(expect.objectContaining({ code: 'TITLE_LENGTH', path: 'title' }))

    const boundary = warningCodes(run(makeStory({ title: '一二三四五六七八九十一二三四五' })))
    expect(boundary).not.toContain('TITLE_LENGTH')
  })

  it('one_liner 不在 20–40 字时只记录软提示', () => {
    expect(warningCodes(run(makeStory({ one_liner: '小'.repeat(19) })))).toContain(
      'ONE_LINER_LENGTH',
    )
    expect(warningCodes(run(makeStory({ one_liner: '小'.repeat(20) })))).not.toContain(
      'ONE_LINER_LENGTH',
    )
    expect(warningCodes(run(makeStory({ one_liner: '小'.repeat(40) })))).not.toContain(
      'ONE_LINER_LENGTH',
    )
    expect(warningCodes(run(makeStory({ one_liner: '小'.repeat(41) })))).toContain(
      'ONE_LINER_LENGTH',
    )
  })

  it('visual_anchor 超过 120 字只记录软提示', () => {
    expect(warningCodes(run(makeStory({ visual_anchor: '光'.repeat(120) })))).not.toContain(
      'VISUAL_ANCHOR_LENGTH',
    )
    expect(warningCodes(run(makeStory({ visual_anchor: '光'.repeat(121) })))).toContain(
      'VISUAL_ANCHOR_LENGTH',
    )
  })

  it('单张 description 不在 60–120 字时只记录软提示', () => {
    const scenesWith = (length: number) => [
      { after_paragraph: 2, description: '景'.repeat(length) },
      { after_paragraph: 5, description: SCENE_DESCRIPTION_TWO },
    ]

    const short = expectPass(run(makeStory({ scenes: scenesWith(59) }))).warnings
    expect(short).toContainEqual(
      expect.objectContaining({ code: 'SCENE_DESCRIPTION_LENGTH', path: 'scenes[0].description' }),
    )
    expect(warningCodes(run(makeStory({ scenes: scenesWith(60) })))).not.toContain(
      'SCENE_DESCRIPTION_LENGTH',
    )
    expect(warningCodes(run(makeStory({ scenes: scenesWith(120) })))).not.toContain(
      'SCENE_DESCRIPTION_LENGTH',
    )
    expect(warningCodes(run(makeStory({ scenes: scenesWith(121) })))).toContain(
      'SCENE_DESCRIPTION_LENGTH',
    )
  })

  it('字数在硬边界内但偏离年龄带目标时只记录软提示', () => {
    expect(warningCodes(run(makeStory({}, 400), '6-7'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 350), '6-7'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 550), '6-7'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 349), '6-7'))).toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 600), '6-7'))).toContain('WORD_COUNT_TARGET')

    expect(warningCodes(run(makeStory({}, 400), '8-9'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 600), '8-9'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 399), '8-9'))).toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 601), '8-9'))).toContain('WORD_COUNT_TARGET')

    expect(warningCodes(run(makeStory({}, 600), '10-12'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 850), '10-12'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 599), '10-12'))).toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 851), '10-12'))).toContain('WORD_COUNT_TARGET')

    expect(warningCodes(run(makeStory({}, 500), '8-10'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 750), '8-10'))).not.toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 400), '8-10'))).toContain('WORD_COUNT_TARGET')
    expect(warningCodes(run(makeStory({}, 800), '8-10'))).toContain('WORD_COUNT_TARGET')
  })

  it('平均句长偏离年龄带时只记录软提示', () => {
    const average14 = makeStory({ paragraphs: makeSentenceParagraphs(14, 5, 6) })
    expect(warningCodes(run(average14, '6-7'))).toContain('SENTENCE_LENGTH_AVERAGE')
    expect(warningCodes(run(average14, '8-9'))).not.toContain('SENTENCE_LENGTH_AVERAGE')
    expect(warningCodes(run(average14, '8-10'))).not.toContain('SENTENCE_LENGTH_AVERAGE')

    const average20 = makeStory({ paragraphs: makeSentenceParagraphs(20, 5, 6) })
    expect(warningCodes(run(average20, '8-9'))).toContain('SENTENCE_LENGTH_AVERAGE')
    expect(warningCodes(run(average20, '10-12'))).not.toContain('SENTENCE_LENGTH_AVERAGE')
    expect(warningCodes(run(average20, '8-10'))).toContain('SENTENCE_LENGTH_AVERAGE')

    const average26 = makeStory({ paragraphs: makeSentenceParagraphs(26, 4, 6) })
    expect(warningCodes(run(average26, '10-12'))).toContain('SENTENCE_LENGTH_AVERAGE')

    const average10 = makeStory({ paragraphs: makeSentenceParagraphs(10, 5, 6) })
    expect(warningCodes(run(average10, '6-7'))).not.toContain('SENTENCE_LENGTH_AVERAGE')
  })

  it('种子角色/场景/物件未在正文出现时逐个记录', () => {
    const missingSeed: Seed = {
      main_tag: '分享',
      character: '小熊',
      scene: '秋日果园',
      object: '风铃',
    }
    const missing = warningCodes(runSurprise(makeStory(), missingSeed))
    expect(missing).toEqual(
      expect.arrayContaining([
        'SEED_CHARACTER_MISSING',
        'SEED_SCENE_MISSING',
        'SEED_OBJECT_MISSING',
      ]),
    )

    const paragraphs = makeParagraphs(400)
    paragraphs[0] += '小松鼠在春日森林里摇响风铃。'
    const presentSeed: Seed = {
      main_tag: '分享',
      character: '小松鼠',
      scene: '春日森林',
      object: '风铃',
    }
    const present = warningCodes(runSurprise(makeStory({ paragraphs }), presentSeed))
    expect(present).not.toContain('SEED_CHARACTER_MISSING')
    expect(present).not.toContain('SEED_SCENE_MISSING')
    expect(present).not.toContain('SEED_OBJECT_MISSING')
  })

  it('软提示永不改变 ok，长度按 Unicode 码点计', () => {
    const result = run(
      makeStory({
        title: '😀'.repeat(16),
        one_liner: '😀'.repeat(40),
        visual_anchor: '😀'.repeat(120),
        scenes: [
          { after_paragraph: 2, description: '😀'.repeat(61) },
          { after_paragraph: 5, description: '😀'.repeat(60) },
        ],
      }),
      '8-10',
    )
    const codes = warningCodes(result)

    expect(codes).toContain('TITLE_LENGTH')
    expect(codes).not.toContain('ONE_LINER_LENGTH')
    expect(codes).not.toContain('VISUAL_ANCHOR_LENGTH')
    expect(codes).not.toContain('SCENE_DESCRIPTION_LENGTH')
  })
})
