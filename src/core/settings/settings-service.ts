import { ERROR_CODES, serviceError, toServiceError } from '@core/contracts/errors'
import type {
  Clock,
  ImageClient,
  SecretCipher,
  SecretReadResult,
  SecretSettingKey,
  SettingsStore,
  TextClient,
} from '@core/contracts/ports'
import type {
  ImageTestInput,
  SettingsPatch,
  SettingsView,
  TestResult,
  TextTestInput,
} from '@core/contracts/types'
import type { LogContext, Logger } from '@core/logging/logger'

export const SETTINGS_KEYS = {
  textBaseUrl: 'text.baseUrl',
  textModel: 'text.model',
  textApiKey: 'text.apiKey',
  imageApiKey: 'image.dashscopeApiKey',
  readerFontSize: 'reader.fontSize',
  readerNightMode: 'reader.nightMode',
  readerPinyinVisible: 'reader.pinyinVisible',
  studioLastAgeBand: 'studio.lastAgeBand',
} as const

/** 测试连接固定短提示：一次最小调用，不加载创作宪法、不建会话（spec §5.1）。 */
export const TEST_TEXT_PROMPT = '请只回复：ok'

const IMAGE_MODEL = 'wan2.7-image'
const MAX_BASE_URL_LENGTH = 2048
const MAX_MODEL_LENGTH = 200
const MAX_API_KEY_LENGTH = 4096

const FONT_SIZES = ['s', 'm', 'l'] as const
const AGE_BANDS = ['6-7', '8-10'] as const

export interface SettingsServiceDeps {
  store: SettingsStore
  cipher: SecretCipher
  textClient: TextClient
  imageClient: ImageClient
  clock: Clock
  logger: Logger
}

/** 薄设置服务：只做 get / update / testText / testImage（spec §6.1）。 */
export interface SettingsService {
  get(): Promise<SettingsView>
  update(patch: SettingsPatch): Promise<SettingsView>
  testText(input?: TextTestInput): Promise<TestResult>
  testImage(input: ImageTestInput): Promise<TestResult>
}

/**
 * 设置存取服务。
 *
 * 默认值只在服务层合并，不预填 DB（spec §2.4）；密钥经 `SecretCipher` 只写不读，
 * 视图只暴露 configured / hint / warning。测试连接不写库、不建会话，结果不入库，
 * 网络/服务错误收敛为 `{ ok:false, latencyMs, message }` 且消息脱敏（ADR-0002）。
 */
export function createSettingsService(deps: SettingsServiceDeps): SettingsService {
  const { store, cipher, textClient, imageClient, clock, logger } = deps

  async function get(): Promise<SettingsView> {
    const all = await store.all()
    return buildView(all)
  }

  function buildView(all: Record<string, string>): SettingsView {
    const textKey = cipher.read(SETTINGS_KEYS.textApiKey, all[SETTINGS_KEYS.textApiKey] ?? null)
    const imageKey = cipher.read(SETTINGS_KEYS.imageApiKey, all[SETTINGS_KEYS.imageApiKey] ?? null)
    const storedFontSize = all[SETTINGS_KEYS.readerFontSize]
    const storedAgeBand = all[SETTINGS_KEYS.studioLastAgeBand]
    return {
      text: {
        baseUrl: all[SETTINGS_KEYS.textBaseUrl] ?? '',
        model: all[SETTINGS_KEYS.textModel] ?? '',
        key: keyView(textKey),
      },
      image: { model: IMAGE_MODEL, key: keyView(imageKey) },
      reader: {
        fontSize: isFontSize(storedFontSize) ? storedFontSize : 'm',
        nightMode: all[SETTINGS_KEYS.readerNightMode] === '1',
        pinyinVisible: all[SETTINGS_KEYS.readerPinyinVisible] !== '0',
      },
      studio: {
        lastAgeBand: isAgeBand(storedAgeBand) ? storedAgeBand : '6-7',
      },
      secretStorage: cipher.isAvailable() ? 'available' : 'unavailable',
    }
  }

  async function update(patch: SettingsPatch): Promise<SettingsView> {
    const operations = planUpdate(patch)
    for (const operation of operations) {
      if (operation.kind === 'remember') {
        cipher.remember(operation.key, operation.plaintext)
        continue
      }
      if (operation.value === null) {
        await store.delete(operation.key)
      } else {
        await store.set(operation.key, operation.value)
      }
    }
    return get()
  }

  function planUpdate(patch: SettingsPatch): UpdateOperation[] {
    const root = asRecord(patch)
    if (root === null) {
      throw invalidInput('设置补丁必须是对象')
    }
    assertKnownKeys(root, ['text', 'image', 'reader', 'studio'], '设置补丁')

    const operations: UpdateOperation[] = []

    if (root.text !== undefined) {
      const text = asSection(root.text, 'text')
      assertKnownKeys(text, ['baseUrl', 'model', 'apiKey'], 'text')
      if (text.baseUrl !== undefined) {
        operations.push({
          kind: 'store',
          key: SETTINGS_KEYS.textBaseUrl,
          value: validateBaseUrl(text.baseUrl),
        })
      }
      if (text.model !== undefined) {
        operations.push({
          kind: 'store',
          key: SETTINGS_KEYS.textModel,
          value: validateModel(text.model),
        })
      }
      if (text.apiKey !== undefined) {
        operations.push(...planSecret(SETTINGS_KEYS.textApiKey, text.apiKey))
      }
    }

    if (root.image !== undefined) {
      const image = asSection(root.image, 'image')
      assertKnownKeys(image, ['apiKey'], 'image')
      if (image.apiKey !== undefined) {
        operations.push(...planSecret(SETTINGS_KEYS.imageApiKey, image.apiKey))
      }
    }

    if (root.reader !== undefined) {
      const reader = asSection(root.reader, 'reader')
      assertKnownKeys(reader, ['fontSize', 'nightMode', 'pinyinVisible'], 'reader')
      if (reader.fontSize !== undefined) {
        if (!isFontSize(reader.fontSize)) {
          throw invalidInput('阅读器字号只能是 s、m 或 l')
        }
        operations.push({
          kind: 'store',
          key: SETTINGS_KEYS.readerFontSize,
          value: reader.fontSize,
        })
      }
      if (reader.nightMode !== undefined) {
        operations.push({
          kind: 'store',
          key: SETTINGS_KEYS.readerNightMode,
          value: flagValue(reader.nightMode, '夜间模式'),
        })
      }
      if (reader.pinyinVisible !== undefined) {
        operations.push({
          kind: 'store',
          key: SETTINGS_KEYS.readerPinyinVisible,
          value: flagValue(reader.pinyinVisible, '拼音显隐'),
        })
      }
    }

    if (root.studio !== undefined) {
      const studio = asSection(root.studio, 'studio')
      assertKnownKeys(studio, ['lastAgeBand'], 'studio')
      if (studio.lastAgeBand !== undefined) {
        if (!isAgeBand(studio.lastAgeBand)) {
          throw invalidInput('年龄带只能是 6-7 或 8-10')
        }
        operations.push({
          kind: 'store',
          key: SETTINGS_KEYS.studioLastAgeBand,
          value: studio.lastAgeBand,
        })
      }
    }

    return operations
  }

  /** 密钥三态：省略=保持、`null`=清除、非空字符串=整体覆盖。 */
  function planSecret(key: SecretSettingKey, value: unknown): UpdateOperation[] {
    if (value === null) {
      return [
        { kind: 'remember', key, plaintext: null },
        { kind: 'store', key, value: null },
      ]
    }
    if (typeof value !== 'string') {
      throw invalidInput('密钥必须是字符串或 null')
    }
    const trimmed = value.trim()
    if (trimmed.length === 0) {
      throw invalidInput('密钥不能为空字符串；如需清除请传 null')
    }
    if (trimmed.length > MAX_API_KEY_LENGTH) {
      throw invalidInput('密钥过长')
    }
    if (!cipher.isAvailable()) {
      // 系统加密不可用：只写本次会话内存，不动旧密文，也绝不写明文落盘。
      return [{ kind: 'remember', key, plaintext: trimmed }]
    }
    return [
      { kind: 'remember', key, plaintext: null },
      { kind: 'store', key, value: cipher.encrypt(trimmed) },
    ]
  }

  async function testText(input?: TextTestInput): Promise<TestResult> {
    const draft = planTextDraft(input)
    const all = await store.all()
    const baseUrl = draft.baseUrl ?? all[SETTINGS_KEYS.textBaseUrl] ?? ''
    const model = draft.model ?? all[SETTINGS_KEYS.textModel] ?? ''
    const apiKey =
      draft.apiKey ??
      cipher.read(SETTINGS_KEYS.textApiKey, all[SETTINGS_KEYS.textApiKey] ?? null).plaintext

    const missing: string[] = []
    if (baseUrl.trim().length === 0) {
      missing.push(SETTINGS_KEYS.textBaseUrl)
    }
    if (model.trim().length === 0) {
      missing.push(SETTINGS_KEYS.textModel)
    }
    if (apiKey === null || apiKey.trim().length === 0) {
      missing.push(SETTINGS_KEYS.textApiKey)
    }
    if (missing.length > 0) {
      throw serviceError(ERROR_CODES.configMissing, '请先完成文本接口设置', { missing })
    }
    const resolvedApiKey = apiKey ?? ''

    const startedAt = clock.now().getTime()
    try {
      await textClient.complete({
        baseUrl,
        model,
        apiKey: resolvedApiKey,
        messages: [{ role: 'user', content: TEST_TEXT_PROMPT }],
      })
      const latencyMs = clock.now().getTime() - startedAt
      logger.info('settings.testText', { ok: true, durationMs: latencyMs, ...hostContext(baseUrl) })
      return { ok: true, latencyMs }
    } catch (error) {
      const failure = toServiceError(error)
      if (failure.code === ERROR_CODES.invalidInput || failure.code === ERROR_CODES.configMissing) {
        throw error
      }
      const latencyMs = clock.now().getTime() - startedAt
      const message = sanitizeMessage(failure.message, [resolvedApiKey])
      logger.warn('settings.testText', {
        ok: false,
        code: failure.code,
        durationMs: latencyMs,
        ...hostContext(baseUrl),
      })
      return { ok: false, latencyMs, message }
    }
  }

  function planTextDraft(input: TextTestInput | undefined): TextTestInput {
    if (input === undefined || input === null) {
      return {}
    }
    const draft = asRecord(input)
    if (draft === null) {
      throw invalidInput('测试连接入参必须是对象')
    }
    assertKnownKeys(draft, ['baseUrl', 'model', 'apiKey'], '测试连接入参')
    const planned: TextTestInput = {}
    const baseUrl = draftString(draft.baseUrl, 'Base URL', validateBaseUrl)
    if (baseUrl !== undefined) {
      planned.baseUrl = baseUrl
    }
    const model = draftString(draft.model, '模型名', validateModel)
    if (model !== undefined) {
      planned.model = model
    }
    const apiKey = draftString(draft.apiKey, '密钥', validateDraftApiKey)
    if (apiKey !== undefined) {
      planned.apiKey = apiKey
    }
    return planned
  }

  async function testImage(input: ImageTestInput): Promise<TestResult> {
    const request = asRecord(input)
    if (request === null) {
      throw invalidInput('测试图像生成需要先确认花费')
    }
    if (request.acknowledgeCost !== true) {
      throw invalidInput('测试图像生成需要先确认花费')
    }
    assertKnownKeys(request, ['apiKey', 'acknowledgeCost'], '测试图像入参')
    const draftKey = draftString(request.apiKey, '密钥', validateDraftApiKey)
    const all = await store.all()
    const apiKey =
      draftKey ??
      cipher.read(SETTINGS_KEYS.imageApiKey, all[SETTINGS_KEYS.imageApiKey] ?? null).plaintext
    if (apiKey === null || apiKey.trim().length === 0) {
      throw serviceError(ERROR_CODES.configMissing, '请先填写百炼图像密钥', {
        missing: [SETTINGS_KEYS.imageApiKey],
      })
    }

    const startedAt = clock.now().getTime()
    try {
      const result = await imageClient.testImage({ apiKey, acknowledgeCost: true })
      const latencyMs = clock.now().getTime() - startedAt
      if (result.ok) {
        logger.info('settings.testImage', { ok: true, durationMs: latencyMs })
        return { ok: true, latencyMs }
      }
      logger.warn('settings.testImage', { ok: false, durationMs: latencyMs })
      return {
        ok: false,
        latencyMs,
        message: sanitizeMessage(result.message ?? '图像测试失败，请稍后重试', [apiKey]),
      }
    } catch (error) {
      const failure = toServiceError(error)
      if (failure.code === ERROR_CODES.invalidInput || failure.code === ERROR_CODES.configMissing) {
        throw error
      }
      const latencyMs = clock.now().getTime() - startedAt
      logger.warn('settings.testImage', {
        ok: false,
        code: failure.code,
        durationMs: latencyMs,
      })
      return { ok: false, latencyMs, message: sanitizeMessage(failure.message, [apiKey]) }
    }
  }

  return { get, update, testText, testImage }
}

type UpdateOperation =
  | { kind: 'store'; key: string; value: string | null }
  | { kind: 'remember'; key: SecretSettingKey; plaintext: string | null }

function keyView(result: SecretReadResult): SettingsView['text']['key'] {
  if (result.warning !== undefined) {
    return { configured: result.configured, hint: result.hint, warning: result.warning }
  }
  return { configured: result.configured, hint: result.hint }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asSection(value: unknown, name: string): Record<string, unknown> {
  const section = asRecord(value)
  if (section === null) {
    throw invalidInput(`设置项 ${name} 必须是对象`)
  }
  return section
}

function assertKnownKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  where: string,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      throw invalidInput(`${where} 含未知键：${key}`)
    }
  }
}

function validateBaseUrl(value: unknown): string {
  if (typeof value !== 'string') {
    throw invalidInput('Base URL 必须是字符串')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return ''
  }
  if (trimmed.length > MAX_BASE_URL_LENGTH) {
    throw invalidInput('Base URL 过长')
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw invalidInput('Base URL 无效，需为 http(s) 地址')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw invalidInput('Base URL 仅支持 http 或 https')
  }
  return trimmed
}

function validateModel(value: unknown): string {
  if (typeof value !== 'string') {
    throw invalidInput('模型名必须是字符串')
  }
  const trimmed = value.trim()
  if (trimmed.length > MAX_MODEL_LENGTH) {
    throw invalidInput('模型名过长')
  }
  return trimmed
}

function validateDraftApiKey(value: unknown): string {
  if (typeof value !== 'string') {
    throw invalidInput('密钥必须是字符串')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    throw invalidInput('密钥不能为空字符串')
  }
  if (trimmed.length > MAX_API_KEY_LENGTH) {
    throw invalidInput('密钥过长')
  }
  return trimmed
}

/** 草稿字段：缺省或留白视为未填（回退已保存值）；非空才校验。 */
function draftString(
  value: unknown,
  label: string,
  validate: (value: unknown) => string,
): string | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw invalidInput(`${label}必须是字符串`)
  }
  if (value.trim().length === 0) {
    return undefined
  }
  return validate(value)
}

function flagValue(value: unknown, label: string): string {
  if (typeof value !== 'boolean') {
    throw invalidInput(`${label}必须是布尔值`)
  }
  return value ? '1' : '0'
}

function isFontSize(value: unknown): value is 's' | 'm' | 'l' {
  return typeof value === 'string' && (FONT_SIZES as readonly string[]).includes(value)
}

function isAgeBand(value: unknown): value is '6-7' | '8-10' {
  return typeof value === 'string' && (AGE_BANDS as readonly string[]).includes(value)
}

function hostContext(baseUrl: string): LogContext {
  try {
    return { host: new URL(baseUrl).host }
  } catch {
    return {}
  }
}

/** 消息脱敏：抹掉本次使用的密钥、`enc:v1:` 密文与 Bearer 凭据（ADR-0002）。 */
function sanitizeMessage(message: string, secrets: Array<string | null>): string {
  let output = message
  for (const secret of secrets) {
    if (secret !== null && secret.length > 0) {
      output = output.split(secret).join('[redacted]')
    }
  }
  return output
    .replace(/enc:v1:[A-Za-z0-9+/=]+/g, '[redacted]')
    .replace(/bearer\s+[^\s,;"']+/gi, '[redacted]')
    .replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]')
}

function invalidInput(message: string) {
  return serviceError(ERROR_CODES.invalidInput, message)
}
