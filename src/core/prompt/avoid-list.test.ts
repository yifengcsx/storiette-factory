import { describe, expect, it } from 'vitest'
import type { StoryDigest } from '../contracts/types'
import { AVOID_LIST_LIMIT, formatAvoidList } from './avoid-list'

function digest(overrides: Partial<StoryDigest> = {}): StoryDigest {
  return {
    title: '会发光的小石头',
    oneLiner: '小松鼠捡到发光石头又送回夜空',
    mainTag: '分享',
    endingForm: '物件式',
    ...overrides,
  }
}

describe('避免清单格式化', () => {
  it('每条恰为标题、梗概、主标签、结局形态四项', () => {
    expect(formatAvoidList([digest()])).toBe(
      '1. 《会发光的小石头》｜小松鼠捡到发光石头又送回夜空｜主标签：分享｜结局：物件式',
    )
  })

  it('多条按传入顺序编号', () => {
    const text = formatAvoidList([
      digest(),
      digest({
        title: '风筝飞走了',
        oneLiner: '小乌龟追风筝',
        mainTag: '勇气',
        endingForm: '回归式',
      }),
    ])

    expect(text.split('\n')).toEqual([
      '1. 《会发光的小石头》｜小松鼠捡到发光石头又送回夜空｜主标签：分享｜结局：物件式',
      '2. 《风筝飞走了》｜小乌龟追风筝｜主标签：勇气｜结局：回归式',
    ])
  })

  it('最多 5 条，超过时只取前 5 条且不排序', () => {
    const entries = Array.from({ length: 7 }, (_, index) =>
      digest({ title: `第${index + 1}篇`, oneLiner: `梗概${index + 1}` }),
    )

    const lines = formatAvoidList(entries).split('\n')

    expect(AVOID_LIST_LIMIT).toBe(5)
    expect(lines).toHaveLength(5)
    expect(lines[0]).toContain('《第1篇》')
    expect(lines[4]).toContain('《第5篇》')
    expect(lines.join('\n')).not.toContain('第6篇')
  })

  it('空清单返回空串，不产生「避免清单：」空段落', () => {
    expect(formatAvoidList([])).toBe('')
  })

  it('不修改输入数组与条目', () => {
    const entries = [digest(), digest({ title: '第二篇' })]
    const snapshot = JSON.parse(JSON.stringify(entries)) as StoryDigest[]

    formatAvoidList(entries)

    expect(entries).toEqual(snapshot)
    expect(entries).toHaveLength(2)
  })

  it('即使条目携带额外字段也只输出四项，不泄露正文或密钥', () => {
    const entry = {
      ...digest(),
      paragraphs: ['正文不应出现'],
      apiKey: 'sk-secret',
    } as StoryDigest

    const text = formatAvoidList([entry])

    expect(text).not.toContain('正文不应出现')
    expect(text).not.toContain('sk-secret')
    expect(text).not.toContain('paragraphs')
  })
})
