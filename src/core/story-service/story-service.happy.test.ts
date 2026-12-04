import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import { storyImageUrl } from '../contracts/urls'
import {
  createHarness,
  DEFAULT_WORD_COUNT,
  deferred,
  generatedImage,
  illustrationEvents,
  makeRawStory,
  makeSurpriseStory,
  rawStoryJson,
  recordEvents,
  statePhases,
  waitFor,
  waitForTerminal,
  ZERO_RANDOM_SEED,
} from './test-support'

const INPUT = { ageBand: '6-7' as const, mode: 'inspiration' as const, inspiration: '一条红围巾' }

describe('合法 fixture 的完整管线（验收 1）', () => {
  it('一次文本成功、零重写；事件顺序 generating→validating→illustrating→done；保存恰好一次', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    expect(statePhases(recorder.events, generationId)).toEqual([
      'generating',
      'validating',
      'illustrating',
    ])
    expect(harness.text.calls).toHaveLength(1)
    expect(harness.images.calls).toHaveLength(2)
    expect(harness.repository.inserts).toHaveLength(1)
    expect(harness.illustrationStore.saveTempCalls).toHaveLength(2)
    expect(harness.illustrationStore.promoteCalls).toHaveLength(1)
  })

  it('插图全部并行：两张都在任一完成前提交', async () => {
    const first = deferred<ReturnType<typeof generatedImage>>()
    const second = deferred<ReturnType<typeof generatedImage>>()
    const pending = [first, second]
    const harness = createHarness({
      imageResponder: () => pending.shift()!.promise,
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.images.calls.length === 2, '两张插图都已提交')

    first.resolve(generatedImage())
    second.resolve(generatedImage())

    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('done')
  })

  it('插图 prompt 使用固定风格模板 + visual_anchor + 场景描述', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)
    const raw = makeRawStory()

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const prompt = harness.images.calls[0]?.prompt ?? ''
    expect(prompt).toContain('儿童绘本水彩插画')
    expect(prompt).toContain('水彩纸纹理与湿画法晕染')
    expect(prompt).toContain(raw.visual_anchor)
    expect(prompt).toContain(raw.scenes[0]?.description ?? '')
    expect(prompt).toContain('中景，柔和自然光，低饱和暖色调')
    expect(prompt).toContain('无文字，无水印')
  })

  it('逐张事件带 attempt=1，且以 pending → generating → ready 推进', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const events = illustrationEvents(recorder.events, generationId)
    expect(events.slice(0, 2).map((event) => event.status)).toEqual(['pending', 'pending'])
    expect(events.every((event) => event.attempt > 0 || event.status === 'pending')).toBe(true)

    for (const sceneIndex of [0, 1]) {
      const forScene = events.filter((event) => event.sceneIndex === sceneIndex)
      expect(forScene.map((event) => event.status)).toEqual(['pending', 'generating', 'ready'])
      expect(forScene[1]?.attempt).toBe(1)
      expect(forScene[2]?.attempt).toBe(1)
    }
  })

  it('图片字节原样写入临时文件，扩展名按 MIME 透传', async () => {
    const harness = createHarness({
      imageResponder: () => ({
        bytes: Uint8Array.from([9, 8, 7, 6]),
        ext: 'jpg',
        mime: 'image/jpeg',
      }),
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    expect(harness.illustrationStore.saveTempCalls).toHaveLength(2)
    for (const call of harness.illustrationStore.saveTempCalls) {
      expect(call.generationId).toBe(generationId)
      expect(call.ext).toBe('jpg')
      expect(Array.from(call.bytes)).toEqual([9, 8, 7, 6])
    }
    expect(
      harness.repository.inserts[0]?.illustrations.map((illustration) => illustration.fileName),
    ).toEqual(['0.jpg', '1.jpg'])
  })

  it('done 事件携带 StorySummary，封面取最小 scene_index，URL 由 storyImageUrl 生成', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    if (terminal.type !== 'done') {
      throw new Error('期望 done')
    }
    const summary = terminal.story
    expect(summary.id).toBe(generationId)
    expect(summary.title).toBe(makeRawStory().title)
    expect(summary.mainTag).toBe('友谊')
    expect(summary.subTags).toEqual(['分享'])
    expect(summary.wordCount).toBe(DEFAULT_WORD_COUNT)
    expect(summary.createdAt).toBe('2026-12-02T12:00:00.000Z')
    expect(summary.coverUrl).toBe(storyImageUrl(generationId, '0.png'))
  })
})

describe('成品字段完整（验收 13）', () => {
  it('stories 与 story_illustrations 行按成品时刻完整落库', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)
    const raw = makeRawStory()

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const insert = harness.repository.inserts[0]
    expect(insert).toBeDefined()
    const story = insert!.story
    expect(story).toMatchObject({
      id: generationId,
      createdAt: '2026-12-02T12:00:00.000Z',
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
      seed: null,
      title: raw.title,
      oneLiner: raw.one_liner,
      paragraphs: raw.paragraphs,
      visualAnchor: raw.visual_anchor,
      mainTag: raw.main_tag,
      subTags: raw.sub_tags,
      endingForm: raw.ending_form,
      wordCount: DEFAULT_WORD_COUNT,
      textModel: 'test-model',
      imageModel: 'wan2.7-image',
      promptVersion: '2',
    })
    expect(story.selfCheck).toEqual({
      scores: { ageFit: 5, aftertaste: 4, childlikeLanguage: 5, structure: 4 },
      weakest: raw.self_check.weakest,
      resemblance: raw.self_check.resemblance,
      adaptationNote: raw.self_check.adaptation_note,
    })

    expect(insert!.illustrations).toEqual([
      {
        storyId: generationId,
        sceneIndex: 0,
        afterParagraph: 2,
        description: raw.scenes[0]?.description,
        fileName: '0.png',
      },
      {
        storyId: generationId,
        sceneIndex: 1,
        afterParagraph: 5,
        description: raw.scenes[1]?.description,
        fileName: '1.png',
      },
    ])
  })

  it('随机惊喜落库 seed_json（驼峰 CreativeSeed），灵感模式为 NULL', async () => {
    const harness = createHarness({
      textResponses: [rawStoryJson(makeSurpriseStory())],
      random: () => 0,
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({ ageBand: '6-7', mode: 'surprise' })
    await waitForTerminal(recorder, generationId)

    const story = harness.repository.inserts[0]!.story
    expect(story.seed).toEqual(ZERO_RANDOM_SEED)
    expect(story.inspiration).toBeNull()

    const userMessage = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(userMessage).toContain('主标签：勇气')
    expect(userMessage).toContain('角色：小松鼠')
    expect(userMessage).toContain('场景：春日森林')
    expect(userMessage).toContain('物件：围巾')
  })
})

describe('配置快照（验收 9）', () => {
  it('会话开始后中途改设置不影响本次文本与图像请求', async () => {
    const harness = createHarness()
    const text = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => text.promise)
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')

    harness.settings.values.set('text.baseUrl', 'https://changed.test/v1')
    harness.settings.values.set('text.model', 'changed-model')
    harness.cipher.plaintexts.set('text.apiKey', 'sk-changed')
    harness.cipher.plaintexts.set('image.dashscopeApiKey', 'sk-image-changed')

    text.resolve(rawStoryJson())
    await waitForTerminal(recorder, generationId)

    expect(harness.text.calls[0]?.baseUrl).toBe('https://api.test/v1')
    expect(harness.text.calls[0]?.model).toBe('test-model')
    expect(harness.text.calls[0]?.apiKey).toBe('sk-text')
    expect(harness.images.calls.every((call) => call.apiKey === 'sk-image')).toBe(true)
  })
})

describe('事件订阅（验收 17）', () => {
  it('订阅者抛异常不影响管线，其他订阅者仍收到 done', async () => {
    const harness = createHarness()
    harness.service.subscribe(() => {
      throw new Error('UI 监听器坏了')
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    expect(
      harness.logger.entries.some((entry) => entry.event === 'story.event.listener-failed'),
    ).toBe(true)
    expect(harness.logger.entries.some((entry) => entry.event === 'story.saved')).toBe(true)
  })

  it('退订后不再收到事件，管线照常完成', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)
    recorder.unsubscribe()

    const { generationId } = await harness.service.generate(INPUT)
    await waitFor(
      () => harness.repository.inserts.some((insert) => insert.story.id === generationId),
      '故事已入库',
    )

    expect(recorder.events).toHaveLength(0)
  })

  it('事件与日志只含进度/结果，不含提示词、密钥或签名 URL', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const eventTypes = new Set(recorder.events.map((event) => event.type))
    expect([...eventTypes].sort()).toEqual(['done', 'illustration', 'state'])

    const serializedEvents = JSON.stringify(recorder.events)
    expect(serializedEvents).not.toContain('sk-text')
    expect(serializedEvents).not.toContain('sk-image')
    expect(serializedEvents).not.toContain('儿童绘本水彩插画')

    const serializedLogs = JSON.stringify(harness.logger.entries)
    expect(serializedLogs).not.toContain('sk-text')
    expect(serializedLogs).not.toContain('sk-image')
    expect(serializedLogs).not.toContain('儿童绘本水彩插画')
    expect(serializedLogs).not.toContain('Authorization')
  })
})

describe('保存顺序与回滚（验收 14）', () => {
  it('先 promote 再单事务 insert', async () => {
    const harness = createHarness()
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, generationId)

    const promoteIndex = harness.journal.indexOf(`promote:${generationId}`)
    const insertIndex = harness.journal.indexOf(`insert:${generationId}`)
    expect(promoteIndex).toBeGreaterThanOrEqual(0)
    expect(insertIndex).toBeGreaterThan(promoteIndex)
  })

  it('DB 写入失败删除刚移入的目录、发 failed、不留故事行', async () => {
    const harness = createHarness()
    harness.repository.insertFailure = serviceError(ERROR_CODES.db, '故事库写入失败')
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(INPUT)
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('failed')
    if (terminal.type !== 'failed') {
      throw new Error('期望 failed')
    }
    expect(terminal.stage).toBe('illustration')
    expect(terminal.error.code).toBe('E_DB')
    expect(harness.repository.inserts).toHaveLength(0)
    expect(harness.illustrationStore.deleteFinalCalls).toEqual([generationId])
    expect(harness.journal.indexOf(`deleteFinal:${generationId}`)).toBeGreaterThan(
      harness.journal.indexOf(`insert:${generationId}`),
    )
  })
})

describe('终态释放', () => {
  it('done 后释放 busy，允许开始下一篇', async () => {
    const harness = createHarness({
      textResponses: [rawStoryJson(), rawStoryJson({ title: '第二篇故事' })],
    })
    const recorder = recordEvents(harness.service)

    const first = await harness.service.generate(INPUT)
    await waitForTerminal(recorder, first.generationId)

    const second = await harness.service.generate(INPUT)
    expect(second.generationId).not.toBe(first.generationId)
    await waitForTerminal(recorder, second.generationId)

    expect(harness.repository.inserts).toHaveLength(2)
  })
})
