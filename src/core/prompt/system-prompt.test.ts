import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ENDING_FORMS } from '../rules/endings'
import { TAG_DISAMBIGUATIONS, THEME_TAGS } from '../rules/tags'
import { PROMPT_VERSION, SYSTEM_PROMPT } from './system-prompt'

const DESIGN_DOC = fileURLToPath(
  new URL('../../../.scratch/storiette-mvp/design/06-story-prompt-system.md', import.meta.url),
)
const RESEARCH_DOC = fileURLToPath(
  new URL('../../../.scratch/storiette-mvp/research/01-classics-methodology.md', import.meta.url),
)

/**
 * 从 06 原文中取出 `## 2.` 下的 fenced text 块。
 *
 * 这是逐字搬运的唯一真值来源：测试直接读文档，而不是在测试里再抄一份全文
 * （否则会产生「第三份抄本」）。
 */
function readFencedTextAfterHeading(source: string, headingPrefix: string): string {
  const lines = source.split('\n')
  const headingIndex = lines.findIndex((line) => line.startsWith(headingPrefix))
  if (headingIndex < 0) {
    throw new Error(`06 原文缺少标题：${headingPrefix}`)
  }

  const openingIndex = lines.findIndex(
    (line, index) => index > headingIndex && /^`{3,}text$/.test(line),
  )
  if (openingIndex < 0) {
    throw new Error(`06 原文标题 ${headingPrefix} 下缺少 text 代码块`)
  }

  const openingFence = lines[openingIndex]
  const fenceLength = openingFence.match(/^`+/)?.[0].length ?? 0
  const closingFence = '`'.repeat(fenceLength)
  const closingIndex = lines.findIndex(
    (line, index) => index > openingIndex && line === closingFence,
  )
  if (closingIndex < 0) {
    throw new Error(`06 原文标题 ${headingPrefix} 下的 text 代码块未闭合`)
  }

  return lines.slice(openingIndex + 1, closingIndex).join('\n')
}

const designDoc = readFileSync(DESIGN_DOC, 'utf8')
const researchDoc = readFileSync(RESEARCH_DOC, 'utf8')

function sectionText(startMarker: string, endMarker: string): string {
  const start = SYSTEM_PROMPT.indexOf(startMarker)
  const end = SYSTEM_PROMPT.indexOf(endMarker, start + startMarker.length)
  if (start < 0 || end < 0) {
    throw new Error(`系统提示词缺少区段：${startMarker} … ${endMarker}`)
  }
  return SYSTEM_PROMPT.slice(start + startMarker.length, end)
}

function numberedItems(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\d+\.\s/.test(line))
}

describe('PROMPT_VERSION', () => {
  it('版本号初始为字面量 1', () => {
    // 字面量类型：若常量被放宽为 string，这一行无法通过 typecheck。
    const literal: '1' = PROMPT_VERSION
    expect(literal).toBe('1')
  })
})

describe('系统提示词逐字来源', () => {
  it('与 06 §2 的 text 代码块完全一致（标点、空行、顺序都不变）', () => {
    const source = readFencedTextAfterHeading(designDoc, '## 2. 系统提示词全文')
    expect(SYSTEM_PROMPT).toBe(source)
  })

  it('不是空串且不以空行结尾', () => {
    expect(SYSTEM_PROMPT.length).toBeGreaterThan(3000)
    expect(SYSTEM_PROMPT.endsWith('\n')).toBe(false)
  })
})

describe('12 条适龄红线', () => {
  const redLines = numberedItems(sectionText('【七、12 条适龄红线】', '【八、创作检查表】'))

  it('恰好 12 条，按 1–12 编号', () => {
    expect(redLines).toHaveLength(12)
    expect(redLines.map((line) => line.split('.')[0])).toEqual(
      Array.from({ length: 12 }, (_, index) => String(index + 1)),
    )
  })

  it('每条对应 06 §2 的主题，顺序不变', () => {
    const topics = [
      '无解恐惧',
      '暴力细节',
      '死亡处理',
      '说教',
      '标签化',
      '刻板印象',
      '成人化',
      '恐怖意象',
      '语言超龄',
      '价值偏差',
      '科学错误',
      '结构失控',
    ]
    topics.forEach((topic, index) => {
      expect(redLines[index], `第 ${index + 1} 条红线`).toContain(topic)
    })
  })
})

describe('15 条创作检查表', () => {
  const checklist = numberedItems(sectionText('【八、创作检查表】', '【九、主题标签】'))

  it('恰好 15 条，按 1–15 编号', () => {
    expect(checklist).toHaveLength(15)
    expect(checklist.map((line) => line.split('.')[0])).toEqual(
      Array.from({ length: 15 }, (_, index) => String(index + 1)),
    )
  })

  it('覆盖故事钩子、伏笔、回味与原创性检查', () => {
    const joined = checklist.join('\n')
    expect(joined).toContain('谁想要什么，什么挡着他')
    expect(joined).toContain('前 1/5 出事了吗')
    expect(joined).toContain('伏笔')
    expect(joined).toContain('寓意句')
    expect(joined).toContain('像哪篇经典吗')
  })
})

describe('25 个主题标签与三组消歧', () => {
  it('提示词中的标签定义与 rules/tags.ts 逐项一致', () => {
    const tagSection = sectionText('【九、主题标签】', '近义消歧：')
    const promptTags = tagSection
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('- '))
      .map((line) => {
        const [name, definition] = line.slice(2).split('：')
        return { name, definition }
      })

    expect(promptTags).toEqual(THEME_TAGS.map((tag) => ({ ...tag })))
  })

  it('近义消歧一行与 rules/tags.ts 的三组拼回文本一致', () => {
    const line = SYSTEM_PROMPT.split('\n').find((candidate) => candidate.startsWith('近义消歧：'))
    const composed = TAG_DISAMBIGUATIONS.map((group) => group.distinction).join('；') + '。'
    expect(line).toBe(`近义消歧：${composed}`)
  })
})

describe('八种结局形态', () => {
  it('结局枚举一行与 rules/endings.ts 的顺序一致', () => {
    const line = SYSTEM_PROMPT.split('\n').find((candidate) =>
      candidate.startsWith('- 从八种形态中选 1 种：'),
    )
    expect(line).toBe(`- 从八种形态中选 1 种：${ENDING_FORMS.join('、')}。`)
  })
})

describe('年龄带参数与结构', () => {
  it('两档字数、句长与共同硬边界', () => {
    expect(SYSTEM_PROMPT).toContain('6–7 岁：目标 350–550 字；平均句长 8–12 字，单句不超过 20 字')
    expect(SYSTEM_PROMPT).toContain('8–10 岁：目标 500–750 字；平均句长 12–18 字，单句不超过 28 字')
    expect(SYSTEM_PROMPT).toContain('两档共同：总字数硬边界 300–800')
  })

  it('六拍结构完整', () => {
    expect(SYSTEM_PROMPT).toContain(
      '- 六拍：安稳（1–2 句建立日常）→ 扰动（想要/失去/闯入）→ 三升（三次尝试，代价递进）→ 触底（失败/误解，不超过 1 段）→ 回转（主角做一个选择）→ 余味（动作/画面/物件，1–3 句）。',
    )
  })
})

describe('JSON 输出契约', () => {
  const jsonSection = sectionText('【十一、输出 JSON】', '【十二、自检】')
  const jsonStart = jsonSection.indexOf('{')
  const jsonEnd = jsonSection.lastIndexOf('}') + 1
  const example = JSON.parse(jsonSection.slice(jsonStart, jsonEnd)) as Record<string, unknown>

  it('九个顶层字段齐全', () => {
    expect(Object.keys(example).sort()).toEqual(
      [
        'title',
        'one_liner',
        'paragraphs',
        'visual_anchor',
        'main_tag',
        'sub_tags',
        'ending_form',
        'scenes',
        'self_check',
      ].sort(),
    )
  })

  it('self_check 四维与三个必填文本字段齐全', () => {
    const selfCheck = example.self_check as Record<string, unknown>
    expect(Object.keys(selfCheck).sort()).toEqual(
      ['scores', 'weakest', 'resemblance', 'adaptation_note'].sort(),
    )
    expect(Object.keys(selfCheck.scores as Record<string, number>).sort()).toEqual(
      ['age_fit', 'aftertaste', 'childlike_language', 'structure'].sort(),
    )
  })

  it('scenes 为 after_paragraph + description 的对象数组', () => {
    const scenes = example.scenes as Array<Record<string, unknown>>
    expect(Array.isArray(scenes)).toBe(true)
    for (const scene of scenes) {
      expect(Object.keys(scene).sort()).toEqual(['after_paragraph', 'description'])
      expect(typeof scene.after_paragraph).toBe('number')
      expect(typeof scene.description).toBe('string')
    }
  })

  it('字段长度与枚举规则逐条存在', () => {
    expect(SYSTEM_PROMPT).toContain('- title 不超过 15 字')
    expect(SYSTEM_PROMPT).toContain('- paragraphs 3–12 段，每段非空。')
    expect(SYSTEM_PROMPT).toContain('- ending_form 只能取：')
    expect(SYSTEM_PROMPT).toContain('- main_tag 从 25 个标签中选 1 个')
    expect(SYSTEM_PROMPT).toContain('self_check.scores 每维 1–5 分')
  })
})

describe('四维自检', () => {
  it('四个维度各有定义，且写明低于 4 分先修改', () => {
    const selfCheck = sectionText('【十二、自检】', '如果 resemblance 填了任何经典篇名')
    for (const dimension of ['age_fit', 'aftertaste', 'childlike_language', 'structure']) {
      expect(selfCheck).toContain(`- ${dimension}：`)
    }
    expect(SYSTEM_PROMPT).toContain('任何一维低于 4 分，就先修改再输出；不要虚报分数。')
  })
})

describe('禁止进入提示词的标签示例', () => {
  /**
   * 06 §5 明确禁止把标签的「典型冲突设定」示例塞进提示词。
   *
   * 这些示例串实际只存在于 01 研究原文的标签表（06 终稿已剔除），
   * 因此阳性对照锚在 01 原文上：同一测试必须先能在原文命中，否定断言才不是空转。
   */
  const FORBIDDEN_EXAMPLES = [
    '对手/黑暗/第一次上台比自己大',
    '大人说"别碰"、规则与探索冲突',
    '只剩一份、自己也很想要',
    '三次失败、想放弃、别人已经成功',
  ]

  it('系统提示词与 06 终稿都不含这些示例', () => {
    for (const example of FORBIDDEN_EXAMPLES) {
      expect(SYSTEM_PROMPT, example).not.toContain(example)
      expect(designDoc, example).not.toContain(example)
    }
    expect(SYSTEM_PROMPT).not.toContain('典型冲突')
  })

  it('阳性对照：同一批示例串确实存在于 01 研究原文', () => {
    for (const example of FORBIDDEN_EXAMPLES) {
      expect(researchDoc, example).toContain(example)
    }
  })

  it('06 终稿自身声明这类示例不得进入提示词', () => {
    expect(designDoc).toContain('不含标签的"典型冲突设定"示例')
  })
})
