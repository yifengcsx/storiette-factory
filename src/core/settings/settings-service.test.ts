import { describe, expect, it } from 'vitest'
import { serviceError } from '@core/contracts/errors'
import type {
  Clock,
  ImageClient,
  ImageTestRequest,
  SecretCipher,
  SecretReadResult,
  SecretSettingKey,
  SettingsStore,
  TextClient,
  TextCompletionRequest,
} from '@core/contracts/ports'
import type { ImageTestInput, SettingsPatch, SettingsView } from '@core/contracts/types'
import type { LogContext, Logger, LogLevel } from '@core/logging/logger'
import { createSettingsService, type SettingsService } from './settings-service'

const SAVED_TEXT_KEY = 'sk-test-SECRET-ab12'
const SAVED_IMAGE_KEY = 'sk-image-SECRET-cd34'

interface RecordedWrite {
  op: 'set' | 'delete'
  key: string
  value?: string
}

interface FakeStore {
  data: Map<string, string>
  writes: RecordedWrite[]
  store: SettingsStore
}

function createFakeStore(initial: Record<string, string> = {}): FakeStore {
  const data = new Map(Object.entries(initial))
  const writes: RecordedWrite[] = []
  return {
    data,
    writes,
    store: {
      async get(key) {
        return data.get(key) ?? null
      },
      async set(key, value) {
        writes.push({ op: 'set', key, value })
        data.set(key, value)
      },
      async delete(key) {
        writes.push({ op: 'delete', key })
        data.delete(key)
      },
      async all() {
        return Object.fromEntries(data)
      },
    },
  }
}

interface FakeCipher {
  cipher: SecretCipher
  /** 可解密的历史密钥，代表“safeStorage 可用且旧密文可读”。 */
  saved: Map<SecretSettingKey, string>
  /** `remember` 写入的会话密钥（safeStorage 不可用回退）。 */
  session: Map<SecretSettingKey, string>
  encrypted: string[]
  encryptedValues: string[]
  reads: Array<{ key: SecretSettingKey; storedValue: string | null }>
}

function createFakeCipher(options: {
  available?: boolean
  saved?: Partial<Record<SecretSettingKey, string>>
}): FakeCipher {
  const available = options.available ?? true
  const saved = new Map<SecretSettingKey, string>(Object.entries(options.saved ?? {}) as never)
  const session = new Map<SecretSettingKey, string>()
  const encrypted: string[] = []
  const encryptedValues: string[] = []
  const reads: Array<{ key: SecretSettingKey; storedValue: string | null }> = []

  const hintOf = (plaintext: string): string => `…${plaintext.slice(-4)}`

  return {
    saved,
    session,
    encrypted,
    encryptedValues,
    reads,
    cipher: {
      isAvailable: () => available,
      encrypt(plaintext) {
        encrypted.push(plaintext)
        const ciphertext = `enc:v1:fake-${encrypted.length}`
        encryptedValues.push(ciphertext)
        return ciphertext
      },
      read(key, storedValue): SecretReadResult {
        reads.push({ key, storedValue })
        const sessionValue = session.get(key)
        if (sessionValue !== undefined) {
          return { plaintext: sessionValue, configured: true, hint: hintOf(sessionValue) }
        }
        if (storedValue === null) {
          return { plaintext: null, configured: false, hint: '' }
        }
        const savedValue = saved.get(key)
        if (savedValue !== undefined) {
          return { plaintext: savedValue, configured: true, hint: hintOf(savedValue) }
        }
        const fakeMatch = /^enc:v1:fake-(\d+)$/.exec(storedValue)
        const decoded = fakeMatch === null ? undefined : encrypted[Number(fakeMatch[1]) - 1]
        if (decoded !== undefined) {
          return { plaintext: decoded, configured: true, hint: hintOf(decoded) }
        }
        return { plaintext: null, configured: false, hint: '', warning: 'unreadable' }
      },
      remember(key, plaintext) {
        if (plaintext === null || plaintext.length === 0) {
          session.delete(key)
          return
        }
        session.set(key, plaintext)
      },
    },
  }
}

interface FakeTextClient {
  calls: TextCompletionRequest[]
  /** 下一次调用前推进的毫秒数，用于断言注入 Clock 的耗时。 */
  advanceMs: number
  nextError: unknown
  client: TextClient
}

function createFakeTextClient(): FakeTextClient {
  const state: FakeTextClient = {
    calls: [],
    advanceMs: 0,
    nextError: null,
    client: {
      async complete(request) {
        state.calls.push(request)
        if (state.nextError !== null) {
          throw state.nextError
        }
        return 'ok'
      },
    },
  }
  return state
}

interface FakeImageClient {
  testCalls: ImageTestRequest[]
  generateCalls: unknown[]
  nextError: unknown
  nextResult: { ok: boolean; latencyMs: number; message?: string }
  client: ImageClient
}

function createFakeImageClient(): FakeImageClient {
  const state: FakeImageClient = {
    testCalls: [],
    generateCalls: [],
    nextError: null,
    nextResult: { ok: true, latencyMs: 1 },
    client: {
      async generateOne(request) {
        state.generateCalls.push(request)
        return { bytes: new Uint8Array(), ext: 'png', mime: 'image/png' }
      },
      async testImage(request) {
        state.testCalls.push(request)
        if (state.nextError !== null) {
          throw state.nextError
        }
        return state.nextResult
      },
    },
  }
  return state
}

interface FakeClock {
  set(iso: string): void
  advance(ms: number): void
  clock: Clock
}

function createFakeClock(startIso = '2026-12-02T10:00:00.000Z', stepMs = 0): FakeClock {
  let current = Date.parse(startIso)
  return {
    set(iso) {
      current = Date.parse(iso)
    },
    advance(ms) {
      current += ms
    },
    clock: {
      now: () => {
        const value = current
        current += stepMs
        return new Date(value)
      },
    },
  }
}

interface FakeLogger {
  entries: Array<{ level: LogLevel; event: string; context: LogContext }>
  logger: Logger
}

function createFakeLogger(): FakeLogger {
  const entries: FakeLogger['entries'] = []
  const push =
    (level: LogLevel) =>
    (event: string, context?: LogContext): void => {
      entries.push({ level, event, context: context ?? {} })
    }
  return {
    entries,
    logger: { debug: push('debug'), info: push('info'), warn: push('warn'), error: push('error') },
  }
}

interface Harness {
  service: SettingsService
  store: FakeStore
  cipher: FakeCipher
  text: FakeTextClient
  image: FakeImageClient
  clock: FakeClock
  logger: FakeLogger
}

function setup(
  options: {
    settings?: Record<string, string>
    cipher?: Parameters<typeof createFakeCipher>[0]
    clockStepMs?: number
  } = {},
): Harness {
  const store = createFakeStore(options.settings)
  const cipher = createFakeCipher(options.cipher ?? {})
  const text = createFakeTextClient()
  const image = createFakeImageClient()
  const clock = createFakeClock('2026-12-02T10:00:00.000Z', options.clockStepMs ?? 0)
  const logger = createFakeLogger()
  const service = createSettingsService({
    store: store.store,
    cipher: cipher.cipher,
    textClient: text.client,
    imageClient: image.client,
    clock: clock.clock,
    logger: logger.logger,
  })
  return { service, store, cipher, text, image, clock, logger }
}

describe('SettingsService', () => {
  it('空库合并默认值：文本配置为空、阅读器 m/false/true、密钥未配置，无 studio 段', async () => {
    const h = setup()

    const view = await h.service.get()

    const expected: SettingsView = {
      text: { baseUrl: '', model: '', key: { configured: false, hint: '' } },
      image: { model: 'wan2.7-image', key: { configured: false, hint: '' } },
      reader: { fontSize: 'm', nightMode: false, pinyinVisible: true },
      secretStorage: 'available',
    }
    expect(view).toEqual(expected)
    expect(h.store.writes).toEqual([])
  })

  it('get 读取已保存配置与可解密密钥：视图只有 configured/hint，无明文、无密文', async () => {
    const h = setup({
      settings: {
        'text.baseUrl': 'https://api.deepseek.com/v1',
        'text.model': 'deepseek-v4-flash',
        'text.apiKey': 'enc:v1:stored-text',
        'image.dashscopeApiKey': 'enc:v1:stored-image',
        'reader.fontSize': 'l',
        'reader.nightMode': '1',
        'reader.pinyinVisible': '0',
        'studio.lastAgeBand': '8-10',
      },
      cipher: {
        saved: { 'text.apiKey': SAVED_TEXT_KEY, 'image.dashscopeApiKey': SAVED_IMAGE_KEY },
      },
    })

    const view = await h.service.get()

    expect(view.text).toEqual({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4-flash',
      key: { configured: true, hint: '…ab12' },
    })
    expect(view.image).toEqual({ model: 'wan2.7-image', key: { configured: true, hint: '…cd34' } })
    expect(view.reader).toEqual({ fontSize: 'l', nightMode: true, pinyinVisible: false })
    expect(view).not.toHaveProperty('studio')

    const serialized = JSON.stringify(view)
    expect(serialized).not.toContain(SAVED_TEXT_KEY)
    expect(serialized).not.toContain(SAVED_IMAGE_KEY)
    expect(serialized).not.toContain('enc:v1:')
    expect(h.store.writes).toEqual([])
  })

  it('旧库 studio.* 行保留：不读取、不迁移、不删除', async () => {
    const h = setup({
      settings: { 'studio.lastAgeBand': '8-10' },
    })

    const view = await h.service.get()

    expect(view).not.toHaveProperty('studio')
    expect(h.store.data.get('studio.lastAgeBand')).toBe('8-10')
    expect(h.store.writes).toEqual([])
  })

  it('update 写入阅读器偏好与文本字段（trim 后落库）并返回最新视图', async () => {
    const h = setup()

    const view = await h.service.update({
      text: { baseUrl: ' https://api.deepseek.com/v1 ', model: ' deepseek-v4-flash ' },
      reader: { fontSize: 'l', nightMode: true, pinyinVisible: false },
    })

    expect(h.store.data).toEqual(
      new Map([
        ['text.baseUrl', 'https://api.deepseek.com/v1'],
        ['text.model', 'deepseek-v4-flash'],
        ['reader.fontSize', 'l'],
        ['reader.nightMode', '1'],
        ['reader.pinyinVisible', '0'],
      ]),
    )
    expect(view.reader).toEqual({ fontSize: 'l', nightMode: true, pinyinVisible: false })
    expect(view).not.toHaveProperty('studio')
    expect(view.text.baseUrl).toBe('https://api.deepseek.com/v1')
    expect(view.text.model).toBe('deepseek-v4-flash')
  })

  it('密钥三态：非空字符串加密覆盖、null 清除、省略保持；明文不落库', async () => {
    const h = setup()

    const created = await h.service.update({ text: { apiKey: SAVED_TEXT_KEY } })
    expect(h.cipher.encrypted).toEqual([SAVED_TEXT_KEY])
    expect(h.store.data.get('text.apiKey')).toBe('enc:v1:fake-1')
    expect(created.text.key).toEqual({ configured: true, hint: '…ab12' })

    const kept = await h.service.update({ text: { model: 'deepseek-v4-flash' } })
    expect(h.store.data.get('text.apiKey')).toBe('enc:v1:fake-1')
    expect(kept.text.key).toEqual({ configured: true, hint: '…ab12' })

    const replaced = await h.service.update({
      text: { apiKey: SAVED_IMAGE_KEY },
      image: { apiKey: 'sk-image-new-9999' },
    })
    expect(h.store.data.get('text.apiKey')).toBe('enc:v1:fake-2')
    expect(h.store.data.get('image.dashscopeApiKey')).toBe('enc:v1:fake-3')
    expect(replaced.text.key).toEqual({ configured: true, hint: '…cd34' })
    expect(replaced.image.key).toEqual({ configured: true, hint: '…9999' })

    const cleared = await h.service.update({
      text: { apiKey: null },
      image: { apiKey: null },
    })
    expect(h.store.data.has('text.apiKey')).toBe(false)
    expect(h.store.data.has('image.dashscopeApiKey')).toBe(false)
    expect(cleared.text.key).toEqual({ configured: false, hint: '' })
    expect(cleared.image.key).toEqual({ configured: false, hint: '' })

    expect(JSON.stringify([...h.store.data.values()])).not.toContain(SAVED_TEXT_KEY)
    expect(JSON.stringify([...h.store.data.values()])).not.toContain('sk-image-new-9999')
  })

  it('补丁校验：未知键、空密钥、非法枚举/URL/类型均 E_INVALID_INPUT，且不产生写入', async () => {
    const h = setup()

    const invalidPatches: unknown[] = [
      null,
      { text: { apiKey: '' } },
      { text: { apiKey: '   ' } },
      { image: { apiKey: '' } },
      { unknown: {} },
      { text: { apiKeyy: 'sk-x' } },
      { reader: { fontSize: 'xl' } },
      { studio: { lastAgeBand: '8-9' } },
      { text: { baseUrl: 'ftp://example.com' } },
      { text: { baseUrl: 'not a url' } },
      { text: { baseUrl: `https://example.com/${'x'.repeat(2048)}` } },
      { text: { model: 'x'.repeat(201) } },
      { reader: { nightMode: '1' } },
      { reader: { pinyinVisible: 0 } },
    ]

    for (const patch of invalidPatches) {
      await expect(
        h.service.update(patch as SettingsPatch),
        JSON.stringify(patch),
      ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    }
    expect(h.store.writes).toEqual([])
    expect(h.cipher.encrypted).toEqual([])
  })

  it('空 baseUrl 与空 model 合法；批量补丁先整体校验，非法时不部分写入', async () => {
    const h = setup({
      settings: { 'text.baseUrl': 'https://a.example/v1', 'text.model': 'demo' },
    })

    await h.service.update({ text: { baseUrl: '', model: '   ' } })
    expect(h.store.data.get('text.baseUrl')).toBe('')
    expect(h.store.data.get('text.model')).toBe('')

    await expect(
      h.service.update({
        reader: { fontSize: 'l', nightMode: true },
        studio: { lastAgeBand: '8-9' },
      } as never),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    expect(h.store.data.has('reader.fontSize')).toBe(false)
    expect(h.store.data.has('reader.nightMode')).toBe(false)
  })

  it('库中非法枚举值回退默认值而不是报错', async () => {
    const h = setup({
      settings: {
        'reader.fontSize': 'xl',
        'reader.nightMode': 'yes',
        'reader.pinyinVisible': 'maybe',
      },
    })

    const view = await h.service.get()

    expect(view.reader).toEqual({ fontSize: 'm', nightMode: false, pinyinVisible: true })
  })

  it('safeStorage 不可用：旧密文不可读，新密钥只写会话内存，视图标记 unavailable', async () => {
    const h = setup({
      settings: { 'text.apiKey': 'enc:v1:legacy' },
      cipher: { available: false },
    })

    const initial = await h.service.get()
    expect(initial.secretStorage).toBe('unavailable')
    expect(initial.text.key).toEqual({ configured: false, hint: '', warning: 'unreadable' })

    const view = await h.service.update({
      text: { apiKey: SAVED_TEXT_KEY },
      image: { apiKey: SAVED_IMAGE_KEY },
    })

    expect(h.store.writes).toEqual([])
    expect(h.store.data.get('text.apiKey')).toBe('enc:v1:legacy')
    expect(h.cipher.encrypted).toEqual([])
    expect(h.cipher.session.get('text.apiKey')).toBe(SAVED_TEXT_KEY)
    expect(h.cipher.session.get('image.dashscopeApiKey')).toBe(SAVED_IMAGE_KEY)
    expect(view.secretStorage).toBe('unavailable')
    expect(view.text.key).toEqual({ configured: true, hint: '…ab12' })
    expect(view.image.key).toEqual({ configured: true, hint: '…cd34' })

    const cleared = await h.service.update({ text: { apiKey: null } })
    expect(h.cipher.session.has('text.apiKey')).toBe(false)
    expect(h.store.data.has('text.apiKey')).toBe(false)
    expect(cleared.text.key).toEqual({ configured: false, hint: '' })
  })

  it('testText 草稿优先：一次固定短提示调用，用注入 Clock 计耗时，不写库', async () => {
    const h = setup({
      settings: {
        'text.baseUrl': 'https://saved.example/v1',
        'text.model': 'saved-model',
        'text.apiKey': 'enc:v1:saved',
      },
      cipher: { saved: { 'text.apiKey': SAVED_TEXT_KEY } },
      clockStepMs: 1200,
    })

    const result = await h.service.testText({
      baseUrl: 'https://draft.example/v1',
      model: 'draft-model',
      apiKey: 'sk-draft-draft-9999',
    })

    expect(result).toEqual({ ok: true, latencyMs: 1200 })
    expect(h.text.calls).toEqual([
      {
        baseUrl: 'https://draft.example/v1',
        model: 'draft-model',
        apiKey: 'sk-draft-draft-9999',
        messages: [{ role: 'user', content: '请只回复：ok' }],
      },
    ])
    expect(h.store.writes).toEqual([])
    expect(h.image.testCalls).toEqual([])
    expect(h.logger.entries).toEqual([
      {
        level: 'info',
        event: 'settings.testText',
        context: { ok: true, durationMs: 1200, host: 'draft.example' },
      },
    ])
  })

  it('testText 缺省或留白回退已保存值；缺项 E_CONFIG_MISSING 且 details.missing 列键名', async () => {
    const empty = setup()

    await expect(empty.service.testText()).rejects.toMatchObject({
      code: 'E_CONFIG_MISSING',
      details: { missing: ['text.baseUrl', 'text.model', 'text.apiKey'] },
    })
    expect(empty.text.calls).toEqual([])

    const saved = setup({
      settings: {
        'text.baseUrl': 'https://saved.example/v1',
        'text.model': 'saved-model',
        'text.apiKey': 'enc:v1:saved',
      },
      cipher: { saved: { 'text.apiKey': SAVED_TEXT_KEY } },
    })

    await saved.service.testText({ baseUrl: '   ' })
    expect(saved.text.calls).toHaveLength(1)
    expect(saved.text.calls[0]).toMatchObject({
      baseUrl: 'https://saved.example/v1',
      model: 'saved-model',
      apiKey: SAVED_TEXT_KEY,
    })

    const partial = setup()
    await expect(
      partial.service.testText({ baseUrl: 'https://draft.example/v1' }),
    ).rejects.toMatchObject({
      code: 'E_CONFIG_MISSING',
      details: { missing: ['text.model', 'text.apiKey'] },
    })
  })

  it('testText 网络/服务错误返回 ok:false 与脱敏消息；非法草稿抛 E_INVALID_INPUT 且不调用', async () => {
    const h = setup({
      settings: {
        'text.baseUrl': 'https://api.deepseek.com/v1',
        'text.model': 'deepseek-v4-flash',
        'text.apiKey': 'enc:v1:saved',
      },
      cipher: { saved: { 'text.apiKey': SAVED_TEXT_KEY } },
      clockStepMs: 900,
    })
    h.text.nextError = serviceError('E_TEXT_API', `鉴权失败 Bearer ${SAVED_TEXT_KEY} enc:v1:abc`, {
      status: 401,
    })

    const result = await h.service.testText()

    expect(result.ok).toBe(false)
    expect(result.latencyMs).toBe(900)
    expect(result.message).toContain('鉴权失败')
    expect(result.message).toContain('[redacted]')
    expect(result.message).not.toContain(SAVED_TEXT_KEY)
    expect(result.message).not.toContain('enc:v1:')
    expect(h.store.writes).toEqual([])
    expect(h.logger.entries[0]).toEqual({
      level: 'warn',
      event: 'settings.testText',
      context: { ok: false, code: 'E_TEXT_API', durationMs: 900, host: 'api.deepseek.com' },
    })

    const invalid = setup()
    const invalidDrafts: Array<Record<string, unknown>> = [
      { baseUrl: 'ftp://example.com' },
      { baseUrl: 'not a url' },
      { model: 42 },
      { apiKey: {} },
      { baseUrl: 'https://x.example', unknown: true },
    ]
    for (const draft of invalidDrafts) {
      await expect(
        invalid.service.testText(draft as never),
        JSON.stringify(draft),
      ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    }
    expect(invalid.text.calls).toEqual([])
    expect(invalid.store.writes).toEqual([])
  })

  it('testImage 缺 acknowledgeCost → E_INVALID_INPUT；缺 key → E_CONFIG_MISSING；带确认只测一次 768×768', async () => {
    const noKey = setup({ clockStepMs: 800 })

    await expect(noKey.service.testImage({} as ImageTestInput)).rejects.toMatchObject({
      code: 'E_INVALID_INPUT',
    })
    await expect(noKey.service.testImage(undefined as never)).rejects.toMatchObject({
      code: 'E_INVALID_INPUT',
    })
    await expect(
      noKey.service.testImage({ acknowledgeCost: true, extra: true } as never),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    await expect(
      noKey.service.testImage({ acknowledgeCost: true, apiKey: 42 } as never),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    await expect(noKey.service.testImage({ acknowledgeCost: true })).rejects.toMatchObject({
      code: 'E_CONFIG_MISSING',
      details: { missing: ['image.dashscopeApiKey'] },
    })
    expect(noKey.image.testCalls).toEqual([])

    const saved = setup({
      settings: { 'image.dashscopeApiKey': 'enc:v1:saved' },
      cipher: { saved: { 'image.dashscopeApiKey': SAVED_IMAGE_KEY } },
      clockStepMs: 800,
    })
    saved.image.nextResult = { ok: true, latencyMs: 999_999 }

    const result = await saved.service.testImage({ acknowledgeCost: true })

    expect(result).toEqual({ ok: true, latencyMs: 800 })
    expect(saved.image.testCalls).toEqual([{ apiKey: SAVED_IMAGE_KEY, acknowledgeCost: true }])
    expect(saved.image.generateCalls).toEqual([])
    expect(saved.store.writes).toEqual([])
    expect(saved.logger.entries).toEqual([
      { level: 'info', event: 'settings.testImage', context: { ok: true, durationMs: 800 } },
    ])

    const view = await saved.service.get()
    expect(Object.keys(view).sort()).toEqual(['image', 'reader', 'secretStorage', 'text'])
  })

  it('testImage 草稿 key 优先；服务错误与异常返回 ok:false 且消息不含密钥', async () => {
    const h = setup({ clockStepMs: 500 })
    const draftKey = 'sk-draft-image-9999'
    h.image.nextResult = { ok: false, latencyMs: 1, message: `图像生成失败 Bearer ${draftKey}` }

    const failed = await h.service.testImage({ apiKey: draftKey, acknowledgeCost: true })

    expect(h.image.testCalls).toEqual([{ apiKey: draftKey, acknowledgeCost: true }])
    expect(failed.ok).toBe(false)
    expect(failed.latencyMs).toBe(500)
    expect(failed.message).toContain('图像生成失败')
    expect(failed.message).not.toContain(draftKey)
    expect(h.store.writes).toEqual([])
    expect(h.logger.entries).toEqual([
      { level: 'warn', event: 'settings.testImage', context: { ok: false, durationMs: 500 } },
    ])

    const crashed = setup({ clockStepMs: 300 })
    crashed.image.nextError = new Error(`boom ${draftKey}`)
    const result = await crashed.service.testImage({ apiKey: draftKey, acknowledgeCost: true })

    expect(result).toEqual({ ok: false, latencyMs: 300, message: '发生未知错误，请稍后重试' })
    expect(crashed.logger.entries).toEqual([
      {
        level: 'warn',
        event: 'settings.testImage',
        context: { ok: false, code: 'E_INTERNAL', durationMs: 300 },
      },
    ])
  })

  it('零密钥泄露：视图、日志、错误与测试结果中假密钥与密文零命中，只留尾 4 位提示', async () => {
    const h = setup({ clockStepMs: 100 })
    const outputs: string[] = []

    const view = await h.service.update({
      text: {
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-v4-flash',
        apiKey: SAVED_TEXT_KEY,
      },
      image: { apiKey: SAVED_IMAGE_KEY },
    })
    outputs.push(JSON.stringify(view))

    h.text.nextError = serviceError('E_TEXT_API', `鉴权失败 ${SAVED_TEXT_KEY} enc:v1:deadbeef`, {
      status: 401,
    })
    outputs.push(JSON.stringify(await h.service.testText()))

    h.image.nextResult = { ok: false, latencyMs: 0, message: `图像失败 ${SAVED_IMAGE_KEY}` }
    outputs.push(JSON.stringify(await h.service.testImage({ acknowledgeCost: true })))

    try {
      await h.service.testText({ baseUrl: 'ftp://example.com', apiKey: SAVED_TEXT_KEY })
    } catch (error) {
      outputs.push(JSON.stringify(error))
    }

    outputs.push(JSON.stringify(h.logger.entries))

    const blob = outputs.join('\n')
    expect(blob).not.toContain(SAVED_TEXT_KEY)
    expect(blob).not.toContain(SAVED_IMAGE_KEY)
    expect(blob).not.toContain('enc:v1:')
    expect(blob).toContain('…ab12')
    expect(blob).toContain('…cd34')
    expect(blob).toContain('api.deepseek.com')
    expect(h.logger.entries.length).toBeGreaterThan(0)
  })
})
