import { describe, expect, it } from 'vitest'
import { RAW_OUTPUT_EXCERPT_LIMIT, renderRetryBlock, type ValidationIssue } from './retry'

const RETRY_HEADER = [
  '年龄带 / 模式 / 创作种子或灵感：与上次相同',
  '上次输出未通过校验，请按以下诊断逐条修正后，重新输出完整 JSON（不要解释）：',
].join('\n')

describe('失败重试诊断', () => {
  it('规则 + 位置 + 说明逐条渲染，无规则时退回 06 §4.3 的自然语句', () => {
    const diagnosis: ValidationIssue[] = [
      {
        code: 'WORD_COUNT_RANGE',
        path: 'paragraphs',
        message: '字数 264 字，低于硬边界 300（目标 350–550）。',
      },
      {
        code: 'SCENE_ORDER',
        path: 'scenes[1].after_paragraph',
        message: '必须严格递增且不同段。',
      },
      {
        message: 'resemblance=《灰姑娘》，必须改写为原创。',
      },
    ]

    expect(renderRetryBlock({ diagnosis })).toBe(
      [
        RETRY_HEADER,
        '- [WORD_COUNT_RANGE] paragraphs：字数 264 字，低于硬边界 300（目标 350–550）。',
        '- [SCENE_ORDER] scenes[1].after_paragraph：必须严格递增且不同段。',
        '- resemblance=《灰姑娘》，必须改写为原创。',
      ].join('\n'),
    )
  })

  it('只有规则或只有位置时不留多余分隔符', () => {
    const text = renderRetryBlock({
      diagnosis: [
        { code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' },
        { path: 'self_check.scores.aftertaste', message: '低于 4 分。' },
      ],
    })

    expect(text).toContain('- [JSON_PARSE]：无法解析为单个 JSON 对象。')
    expect(text).toContain('- self_check.scores.aftertaste：低于 4 分。')
  })

  it('detail 附在说明后', () => {
    const text = renderRetryBlock({
      diagnosis: [
        {
          code: 'SCENE_COUNT',
          path: 'scenes',
          message: '数量必须为 2–4 个。',
          detail: '实际 1 个',
        },
      ],
    })

    expect(text).toContain('- [SCENE_COUNT] scenes：数量必须为 2–4 个。（实际 1 个）')
  })

  it('无原始输出时只渲染诊断，不带摘录标题', () => {
    const text = renderRetryBlock({
      diagnosis: [{ code: 'TAG_UNKNOWN', path: 'main_tag', message: '不在 25 标签库。' }],
    })

    expect(text).not.toContain('原始输出')
  })

  it('JSON 解析失败时附原始输出，按码点截断到 500 字', () => {
    const raw = '字'.repeat(600)
    const text = renderRetryBlock({
      diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
      rawOutputExcerpt: raw,
    })

    const lines = text.split('\n')
    expect(lines.at(-2)).toBe('原始输出（前 500 字）：')
    expect(lines.at(-1)).toBe('字'.repeat(RAW_OUTPUT_EXCERPT_LIMIT))
    expect(Array.from(lines.at(-1) ?? '')).toHaveLength(500)
    expect(text).not.toContain('字'.repeat(501))
  })

  it('按 Unicode 码点而非 UTF-16 单元截断', () => {
    const text = renderRetryBlock({
      diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
      rawOutputExcerpt: '😀'.repeat(600),
    })

    expect(text.split('\n').at(-1)).toBe('😀'.repeat(500))
  })

  it('原始输出不足 500 字时原样保留', () => {
    const text = renderRetryBlock({
      diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
      rawOutputExcerpt: 'not json',
    })

    expect(text.endsWith('\n原始输出（前 500 字）：\nnot json')).toBe(true)
  })

  it('空原始输出不产生空摘录段落', () => {
    const text = renderRetryBlock({
      diagnosis: [{ code: 'JSON_PARSE', message: '无法解析为单个 JSON 对象。' }],
      rawOutputExcerpt: '',
    })

    expect(text).not.toContain('原始输出')
  })

  it('诊断列表为空时只保留两行标题', () => {
    expect(renderRetryBlock({ diagnosis: [] })).toBe(RETRY_HEADER)
  })
})
