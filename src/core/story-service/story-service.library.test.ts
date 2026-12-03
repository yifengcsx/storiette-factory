import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import {
  createHarness,
  makeStoryDetail,
  makeStorySummary,
  recordEvents,
  waitForTerminal,
} from './test-support'

describe('list / load 委托仓储（验收 16）', () => {
  it('list 原样返回仓储结果，标签筛选透传', async () => {
    const rows = [makeStorySummary({ id: 'a' }), makeStorySummary({ id: 'b' })]
    const harness = createHarness()
    harness.repository.listRows = rows

    const result = await harness.service.list({ tag: '友谊' })

    expect(result).toBe(rows)
    expect(harness.repository.listQueries).toEqual([{ tag: '友谊' }])
  })

  it('load 返回投影后的详情，不含诊断/去重字段', async () => {
    const detail = makeStoryDetail()
    const harness = createHarness()
    harness.repository.detail = detail

    const result = await harness.service.load({ storyId: detail.id })

    expect(result).toBe(detail)
    expect(harness.repository.loadIds).toEqual([detail.id])
    expect(Object.keys(result).sort()).toEqual(
      [
        'ageBand',
        'createdAt',
        'id',
        'images',
        'inspiration',
        'mainTag',
        'mode',
        'paragraphs',
        'subTags',
        'title',
        'wordCount',
      ].sort(),
    )
  })

  it('仓储 E_NOT_FOUND 原样上抛', async () => {
    const harness = createHarness()
    harness.repository.detail = null

    await expect(harness.service.load({ storyId: 'missing' })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    })
  })
})

describe('buildPrintDocument 服务入口（验收 15）', () => {
  it('读取详情后按纯函数投影，includePinyin 回显', async () => {
    const detail = makeStoryDetail()
    const harness = createHarness()
    harness.repository.detail = detail

    const document = await harness.service.buildPrintDocument({
      storyId: detail.id,
      includePinyin: true,
    })

    expect(harness.repository.loadIds).toEqual([detail.id])
    expect(document.includePinyin).toBe(true)
    expect(document.title).toBe(detail.title)
    expect(document.meta).toEqual({
      ageBand: detail.ageBand,
      tags: [detail.mainTag, ...detail.subTags],
      wordCount: detail.wordCount,
      createdAt: detail.createdAt,
    })
    expect(document.blocks.map((block) => block.kind)).toEqual([
      'paragraph',
      'illustration',
      'paragraph',
      'illustration',
      'paragraph',
    ])
  })
})

describe('导出 / 导入委托归档层（验收 16）', () => {
  it('exportLibrary 透传路径与返回值，不触碰仓储', async () => {
    const harness = createHarness()
    harness.archive.exportResult = { storyCount: 7, illustrationCount: 12 }

    const result = await harness.service.exportLibrary('/tmp/library.zip')

    expect(result).toEqual({ storyCount: 7, illustrationCount: 12 })
    expect(harness.archive.exportCalls).toEqual(['/tmp/library.zip'])
    expect(harness.repository.inserts).toHaveLength(0)
  })

  it('importLibrary 透传路径与返回值', async () => {
    const harness = createHarness()
    harness.archive.importResult = {
      imported: 2,
      skipped: 0,
      failed: 0,
      warnings: [],
    }

    const result = await harness.service.importLibrary('/tmp/library.zip')

    expect(result).toEqual({ imported: 2, skipped: 0, failed: 0, warnings: [] })
    expect(harness.archive.importCalls).toEqual(['/tmp/library.zip'])
  })

  it('归档错误原样上抛', async () => {
    const harness = createHarness()
    harness.archive.exportFailure = serviceError(ERROR_CODES.exportIo, '导出故事库失败')

    await expect(harness.service.exportLibrary('/tmp/library.zip')).rejects.toMatchObject({
      code: 'E_EXPORT_IO',
    })
  })
})

describe('只存成品（验收 11）', () => {
  it('失败/取消的会话不会出现在 list 结果里（仓储无该行）', async () => {
    const harness = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '网络错误')],
    })
    harness.repository.listRows = [makeStorySummary({ id: 'existing' })]
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
    })
    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('failed')

    const list = await harness.service.list({})
    expect(list.map((story) => story.id)).toEqual(['existing'])
    expect(list.some((story) => story.id === generationId)).toBe(false)
    expect(harness.repository.recentCalls).toEqual([])
  })
})
