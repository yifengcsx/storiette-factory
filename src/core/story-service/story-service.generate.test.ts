import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import {
  createHarness,
  deferred,
  makeSurpriseStory,
  rawStoryJson,
  recordEvents,
  waitFor,
  waitForTerminal,
} from './test-support'

const VALID_INSPIRATION_INPUT = {
  ageBand: '6-7' as const,
  mode: 'inspiration' as const,
  inspiration: '一条红围巾',
}

describe('generate 入参校验（spec §3.1）', () => {
  it('年龄带或模式非法 → E_INVALID_INPUT，不建会话、不调文本', async () => {
    const harness = createHarness()

    await expect(
      harness.service.generate({ ageBand: '5-6' as never, mode: 'surprise' }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    await expect(
      harness.service.generate({ ageBand: '6-7', mode: 'unknown' as never }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })

    expect(harness.text.calls).toHaveLength(0)
  })

  it('灵感模式：trim 后为空或超过 100 字 → E_INVALID_INPUT', async () => {
    const harness = createHarness()

    await expect(
      harness.service.generate({ ageBand: '6-7', mode: 'inspiration', inspiration: '   ' }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    await expect(
      harness.service.generate({ ageBand: '6-7', mode: 'inspiration' }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    await expect(
      harness.service.generate({
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '灵'.repeat(101),
      }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })

    expect(harness.text.calls).toHaveLength(0)
  })

  it('regenerate 不是布尔值 → E_INVALID_INPUT', async () => {
    const harness = createHarness()

    await expect(
      harness.service.generate({
        ...VALID_INSPIRATION_INPUT,
        regenerate: 'yes' as never,
      }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })

    expect(harness.text.calls).toHaveLength(0)
  })

  it('灵感两端空白被 trim 后交给文本客户端', async () => {
    const harness = createHarness()
    const text = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => text.promise)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '  一条红围巾  ',
    })

    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')
    expect(generationId).toMatch(/[0-9a-f-]{36}/u)
    expect(harness.text.calls[0]?.messages[1]?.content).toContain('灵感（原文）：一条红围巾')
  })

  it('随机惊喜按年龄带加权采样，用户消息带对应年龄带标签', async () => {
    const harness = createHarness({
      random: () => 0.5,
      textResponses: [rawStoryJson(makeSurpriseStory({}, '感恩'))],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({ ageBand: '8-9', mode: 'surprise' })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    const message = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(message).toContain('年龄带：8–9 岁')
    // 8–9 权重下 rng=0.5 落在「爱」簇，簇内 rng=0.5 取「感恩」。
    expect(message).toContain('主标签：感恩')
  })
})

describe('随机惊喜的主题方向（spec §3）', () => {
  it('有方向时种子主标签来自所选，用户消息含倾向主题行，记录写入 preferredTags', async () => {
    const harness = createHarness({
      random: () => 0.6,
      textResponses: [rawStoryJson(makeSurpriseStory({}, '好奇心'))],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'surprise',
      preferredTags: ['勇气', '好奇心'],
    })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    const message = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(message).toContain('主标签：好奇心')
    expect(message).toContain('倾向主题（尽量涉及，不强制）：勇气')

    const saved = harness.repository.inserts[0]?.story
    expect(saved?.preferredTags).toEqual(['勇气', '好奇心'])
    // 种子 JSON 仍是纯采样结果，不混入方向字段。
    expect(saved?.seed).toEqual({
      mainTag: '好奇心',
      character: saved?.seed?.character,
      scene: saved?.seed?.scene,
      object: saved?.seed?.object,
    })
    expect(Object.keys(saved?.seed ?? {}).sort()).toEqual([
      'character',
      'mainTag',
      'object',
      'scene',
    ])
  })

  it('无方向时记录 preferredTags 为 null，用户消息不含倾向主题', async () => {
    const harness = createHarness({
      random: () => 0,
      textResponses: [rawStoryJson(makeSurpriseStory())],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({ ageBand: '6-7', mode: 'surprise' })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    expect(harness.text.calls[0]?.messages[1]?.content).not.toContain('倾向主题')
    expect(harness.repository.inserts[0]?.story.preferredTags).toBeNull()
  })

  it('灵感模式忽略方向：不渲染、不写入记录', async () => {
    const harness = createHarness({ textResponses: [rawStoryJson()] })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
      preferredTags: ['勇气'],
    })
    const terminal = await waitForTerminal(recorder, generationId)

    expect(terminal.type).toBe('done')
    const message = harness.text.calls[0]?.messages[1]?.content ?? ''
    expect(message).not.toContain('倾向主题')
    expect(harness.repository.inserts[0]?.story.preferredTags).toBeNull()
  })

  it('非法方向在服务端同样拒绝：不建会话、不调文本', async () => {
    const harness = createHarness()

    await expect(
      harness.service.generate({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['不存在的标签' as never],
      }),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    expect(harness.text.calls).toHaveLength(0)
  })
})

describe('配置快照与缺失（spec §3、§6.1）', () => {
  it('缺全部配置 → E_CONFIG_MISSING，details.missing 按固定顺序列出键名', async () => {
    const harness = createHarness({
      settings: {},
      textApiKey: null,
      imageApiKey: null,
    })

    await expect(harness.service.generate(VALID_INSPIRATION_INPUT)).rejects.toMatchObject({
      code: 'E_CONFIG_MISSING',
      details: {
        missing: ['text.baseUrl', 'text.model', 'text.apiKey', 'image.dashscopeApiKey'],
      },
    })

    expect(harness.text.calls).toHaveLength(0)
  })

  it('只缺图像密钥 → details.missing 只含 image.dashscopeApiKey', async () => {
    const harness = createHarness({ imageApiKey: null })

    await expect(harness.service.generate(VALID_INSPIRATION_INPUT)).rejects.toMatchObject({
      code: 'E_CONFIG_MISSING',
      details: { missing: ['image.dashscopeApiKey'] },
    })
  })

  it('密钥从 SecretCipher.read 读取：只存内存（storedValue=null）也算已配置', async () => {
    const harness = createHarness({
      settings: {
        'text.baseUrl': 'https://api.test/v1',
        'text.model': 'test-model',
      },
      textApiKey: 'sk-memory-only',
      imageApiKey: 'sk-image-memory',
    })
    const text = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => text.promise)

    const { generationId } = await harness.service.generate(VALID_INSPIRATION_INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')

    expect(generationId).toBeTruthy()
    expect(harness.cipher.reads).toContainEqual({
      key: 'text.apiKey',
      storedValue: null,
    })
    expect(harness.cipher.reads).toContainEqual({
      key: 'image.dashscopeApiKey',
      storedValue: null,
    })
    expect(harness.text.calls[0]?.apiKey).toBe('sk-memory-only')
  })
})

describe('忙语义（spec §3）', () => {
  it('进行中的会话再次 generate → E_BUSY，不开始第二次文本调用', async () => {
    const harness = createHarness()
    const text = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => text.promise)

    await harness.service.generate(VALID_INSPIRATION_INPUT)
    await waitFor(() => harness.text.calls.length === 1, '文本调用开始')

    await expect(harness.service.generate(VALID_INSPIRATION_INPUT)).rejects.toMatchObject({
      code: 'E_BUSY',
    })
    expect(harness.text.calls).toHaveLength(1)
  })

  it('并发 generate：第二个在会话创建前就返回 E_BUSY', async () => {
    const harness = createHarness()
    const text = deferred<string>()
    harness.text.responses.length = 0
    harness.text.enqueue(() => text.promise)

    const first = harness.service.generate(VALID_INSPIRATION_INPUT)
    const second = harness.service.generate(VALID_INSPIRATION_INPUT)

    await expect(second).rejects.toMatchObject({ code: 'E_BUSY' })
    const { generationId } = await first
    await waitFor(() => harness.text.calls.length === 1, '首个会话开始文本调用')
    expect(generationId).toBeTruthy()
  })

  it('失败态会话仍占用 busy，再次 generate → E_BUSY', async () => {
    const harness = createHarness({
      textResponses: [serviceError(ERROR_CODES.textApi, '网络错误')],
    })
    const recorder = recordEvents(harness.service)

    const { generationId } = await harness.service.generate(VALID_INSPIRATION_INPUT)
    const terminal = await waitForTerminal(recorder, generationId)
    expect(terminal.type).toBe('failed')

    await expect(harness.service.generate(VALID_INSPIRATION_INPUT)).rejects.toMatchObject({
      code: 'E_BUSY',
    })
    expect(harness.text.calls).toHaveLength(1)
  })
})
