import { describe, expect, it } from 'vitest'
import { parseStoryJson } from './parse-story-json'

const STORY_VALUE = {
  title: '会跳的围巾',
  paragraphs: ['第一段', '第二段'],
  scenes: [{ after_paragraph: 1, description: '小松鼠蹲在树枝上。' }],
}

const STORY_JSON = JSON.stringify(STORY_VALUE)

describe('故事 JSON 提取', () => {
  it('纯 JSON 对象直接通过', () => {
    const result = parseStoryJson(STORY_JSON)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toEqual(STORY_VALUE)
    }
  })

  it('剥去 ```json 围栏', () => {
    const result = parseStoryJson(['```json', STORY_JSON, '```'].join('\n'))

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toEqual(STORY_VALUE)
    }
  })

  it('剥去无语言标记的围栏', () => {
    const result = parseStoryJson(['```', STORY_JSON, '```'].join('\n'))

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.title).toBe('会跳的围巾')
    }
  })

  it('剥去说明性前后缀，兜底取第一个 { 到最后一个 }', () => {
    const raw = `好的，下面是故事：\n${STORY_JSON}\n希望你喜欢。`
    const result = parseStoryJson(raw)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toEqual(STORY_VALUE)
    }
  })

  it('忽略首尾空白与 BOM', () => {
    const result = parseStoryJson(`\n\n\uFEFF  ${STORY_JSON}  \n`)

    expect(result.ok).toBe(true)
  })

  it('纯文本失败并带回原始输出，供 13 号票截断', () => {
    const raw = '这是一段纯文本，没有任何 JSON。'
    const result = parseStoryJson(raw)

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issue.code).toBe('JSON_PARSE')
      expect(result.issue.message).toContain('JSON')
      expect(result.rawOutput).toBe(raw)
    }
  })

  it('围栏内的数组或标量不算故事对象', () => {
    for (const body of ['[1, 2]', '[{"title":"x"}]', '"hello"', '42', 'null', 'true']) {
      const result = parseStoryJson(['```json', body, '```'].join('\n'))
      expect(result.ok, body).toBe(false)
    }
  })

  it('空串、裸标量与多个对象失败', () => {
    for (const raw of [
      '',
      '   ',
      '[1, 2]',
      '[{"a":1}]',
      '"hello"',
      'null',
      '{"a":1}{"b":2}',
      '{"a":}',
    ]) {
      const result = parseStoryJson(raw)
      expect(result.ok, raw).toBe(false)
      if (!result.ok) {
        expect(result.issue.code).toBe('JSON_PARSE')
        expect(result.rawOutput).toBe(raw)
      }
    }
  })
})
