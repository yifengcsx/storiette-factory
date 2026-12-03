import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type { ServiceError } from '@core/contracts/errors'
import type { InvokeChannel, InvokeInput } from '@core/contracts/ipc'
import { THEME_TAGS, type ThemeTagName } from '@core/rules/tags'
import type {
  AgeBand,
  BuildPrintDocumentInput,
  GenerateInput,
  GenerationIdInput,
  GenerationMode,
  IllustrationCommandInput,
  ImageTestInput,
  PrintMode,
  PrintRunInput,
  ProtagonistType,
  ReaderFontSize,
  SettingsPatch,
  StoryIdInput,
  StoryListInput,
  TextTestInput,
} from '@core/contracts/types'

/**
 * IPC 入参校验（spec §6.4、DT06）。
 *
 * 主进程不信任渲染层：每个通道在调用 service 前把载荷收敛到契约类型，
 * 未知键、类型、枚举、长度不合形一律抛中文 `E_INVALID_INPUT`。
 * 纯函数、不依赖 Electron，供 handler 与单测共用。
 */

export const INSPIRATION_MAX_LENGTH = 100

/** 新生成只允许三个新带；`'8-10'` 仅作旧值读取/导入/展示。 */
const GENERATION_AGE_BANDS: readonly AgeBand[] = ['6-7', '8-9', '10-12']
/** 随机惊喜主题方向：25 个主题标签，去重后最多 3 个（spec §3）。 */
const THEME_TAG_NAMES = new Set<string>(THEME_TAGS.map((tag) => tag.name))
const MAX_PREFERRED_TAGS = 3
const MODES: readonly GenerationMode[] = ['surprise', 'inspiration']
/** 随机惊喜的主角类型；默认 `any`（spec §3）。 */
const PROTAGONIST_TYPES: readonly ProtagonistType[] = ['any', 'human', 'animal']
const PRINT_MODES: readonly PrintMode[] = ['system', 'pdf']
const FONT_SIZES: readonly ReaderFontSize[] = ['s', 'm', 'l']

/** 建议文件名上限；防止把整段文本塞进保存框。 */
const MAX_SUGGESTED_FILE_NAME_LENGTH = 255

const MAX_BASE_URL_LENGTH = 2048
const MAX_MODEL_LENGTH = 200
const MAX_API_KEY_LENGTH = 4096

function invalidInput(message: string): ServiceError {
  return serviceError(ERROR_CODES.invalidInput, message)
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidInput(`${label}必须是对象`)
  }
  return value as Record<string, unknown>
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

function isAgeBand(value: unknown): value is AgeBand {
  return typeof value === 'string' && (GENERATION_AGE_BANDS as readonly string[]).includes(value)
}

function isMode(value: unknown): value is GenerationMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value)
}

/** `story:generate`：枚举、布尔与灵感 trim 后 1–100 字（灵感模式）。 */
function validateGenerate(payload: unknown): GenerateInput {
  const record = asRecord(payload, '生成参数')
  assertKnownKeys(
    record,
    ['ageBand', 'mode', 'inspiration', 'preferredTags', 'protagonistType', 'regenerate'],
    '故事生成参数',
  )

  const ageBand = record['ageBand']
  if (!isAgeBand(ageBand)) {
    throw invalidInput('年龄带只能是 6-7、8-9 或 10-12')
  }
  const mode = record['mode']
  if (!isMode(mode)) {
    throw invalidInput('模式只能是 surprise 或 inspiration')
  }
  const regenerate = record['regenerate']
  if (regenerate !== undefined && typeof regenerate !== 'boolean') {
    throw invalidInput('regenerate 必须是布尔值')
  }

  const input: GenerateInput = { ageBand, mode, regenerate: regenerate === true }
  const inspiration = record['inspiration']
  if (mode === 'inspiration') {
    if (typeof inspiration !== 'string') {
      throw invalidInput('灵感模式需要灵感原文')
    }
    const trimmed = inspiration.trim()
    if (trimmed.length === 0) {
      throw invalidInput('灵感不能为空')
    }
    if (Array.from(trimmed).length > INSPIRATION_MAX_LENGTH) {
      throw invalidInput(`灵感不能超过 ${INSPIRATION_MAX_LENGTH} 字`)
    }
    input.inspiration = trimmed
  } else if (inspiration !== undefined && typeof inspiration !== 'string') {
    // 随机惊喜模式忽略灵感内容，但仍拒绝非字符串，避免把对象透传到 service。
    throw invalidInput('灵感必须是字符串')
  }

  // 方向与主角类型先校验形状（两种模式都拒绝非法值），但只有随机惊喜透传到 service。
  const preferredTags = validatePreferredTags(record['preferredTags'])
  if (mode === 'surprise' && preferredTags !== null) {
    input.preferredTags = preferredTags
  }
  const protagonistType = validateProtagonistType(record['protagonistType'])
  if (mode === 'surprise' && protagonistType !== null) {
    input.protagonistType = protagonistType
  }

  return input
}

/** 主角类型：三值缺省 `null`（service 默认 any）；其他值拒绝。 */
function validateProtagonistType(value: unknown): ProtagonistType | null {
  if (value === undefined) {
    return null
  }
  if (typeof value !== 'string' || !(PROTAGONIST_TYPES as readonly string[]).includes(value)) {
    throw invalidInput('主角类型只能是 any、human 或 animal')
  }
  return value as ProtagonistType
}

/** 方向：去重后 1–3 个合法主题标签；空数组视为无方向。 */
function validatePreferredTags(value: unknown): ThemeTagName[] | null {
  if (value === undefined) {
    return null
  }
  if (!Array.isArray(value)) {
    throw invalidInput('主题方向必须是数组')
  }
  const tags: ThemeTagName[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !THEME_TAG_NAMES.has(item)) {
      throw invalidInput('主题方向只能从 25 个主题标签里选')
    }
    if (!tags.includes(item as ThemeTagName)) {
      tags.push(item as ThemeTagName)
    }
  }
  if (tags.length > MAX_PREFERRED_TAGS) {
    throw invalidInput(`主题方向最多选 ${MAX_PREFERRED_TAGS} 个`)
  }
  return tags.length === 0 ? null : tags
}

/** 非空（trim 后）字符串；ID 只去首尾空白，不改变内部。 */
function requireNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidInput(`${label}必须是非空字符串`)
  }
  return value.trim()
}

function requireNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw invalidInput(`${label}必须是非负整数`)
  }
  return value
}

function validateGenerationId(payload: unknown, where: string): GenerationIdInput {
  const record = asRecord(payload, where)
  assertKnownKeys(record, ['generationId'], where)
  return { generationId: requireNonEmptyString(record['generationId'], 'generationId') }
}

function validateIllustrationCommand(payload: unknown, where: string): IllustrationCommandInput {
  const record = asRecord(payload, where)
  assertKnownKeys(record, ['generationId', 'sceneIndex'], where)
  return {
    generationId: requireNonEmptyString(record['generationId'], 'generationId'),
    sceneIndex: requireNonNegativeInteger(record['sceneIndex'], 'sceneIndex'),
  }
}

/** `story:list`：无入参等价空查询；tag 若传必须非空字符串。 */
function validateStoryList(payload: unknown): StoryListInput {
  if (payload === undefined || payload === null) {
    return {}
  }
  const record = asRecord(payload, '书库查询参数')
  assertKnownKeys(record, ['tag'], '书库查询参数')
  const tag = record['tag']
  if (tag === undefined) {
    return {}
  }
  return { tag: requireNonEmptyString(tag, 'tag') }
}

function validateStoryId(payload: unknown, where: string): StoryIdInput {
  const record = asRecord(payload, where)
  assertKnownKeys(record, ['storyId'], where)
  return { storyId: requireNonEmptyString(record['storyId'], 'storyId') }
}

/** `story:build-print-document`：storyId 非空 + 布尔 includePinyin。 */
function validateBuildPrintDocument(payload: unknown): BuildPrintDocumentInput {
  const record = asRecord(payload, '打印稿参数')
  assertKnownKeys(record, ['storyId', 'includePinyin'], '打印稿参数')
  const includePinyin = record['includePinyin']
  if (typeof includePinyin !== 'boolean') {
    throw invalidInput('includePinyin 必须是布尔值')
  }
  return {
    storyId: requireNonEmptyString(record['storyId'], 'storyId'),
    includePinyin,
  }
}

/** 无入参通道：渲染层不能借 IPC 传路径或任意字段。 */
function validateNoInput(payload: unknown): void {
  if (payload !== undefined) {
    throw invalidInput('该通道不接受入参')
  }
}

/** `print:run`：pdf 模式接受建议文件名；system 模式忽略文件名。 */
function validatePrintRun(payload: unknown): PrintRunInput {
  const record = asRecord(payload, '打印参数')
  assertKnownKeys(record, ['mode', 'suggestedFileName'], '打印参数')
  const mode = record['mode']
  if (typeof mode !== 'string' || !(PRINT_MODES as readonly string[]).includes(mode)) {
    throw invalidInput('mode 只能是 system 或 pdf')
  }
  if (mode === 'system') {
    return { mode: 'system' }
  }
  const suggestedFileName = record['suggestedFileName']
  if (suggestedFileName === undefined) {
    return { mode: 'pdf' }
  }
  if (typeof suggestedFileName !== 'string') {
    throw invalidInput('suggestedFileName 必须是字符串')
  }
  const trimmed = suggestedFileName.trim()
  if (Array.from(trimmed).length > MAX_SUGGESTED_FILE_NAME_LENGTH) {
    throw invalidInput('suggestedFileName 过长')
  }
  return trimmed.length === 0 ? { mode: 'pdf' } : { mode: 'pdf', suggestedFileName: trimmed }
}

/** `settings:update`：已知键、类型、枚举与密钥 string|null；未知键拒绝。 */
function validateSettingsPatch(payload: unknown): SettingsPatch {
  const root = asRecord(payload, '设置补丁')
  assertKnownKeys(root, ['text', 'image', 'reader'], '设置补丁')
  const patch: SettingsPatch = {}

  if (root['text'] !== undefined) {
    const text = asRecord(root['text'], '设置项 text')
    assertKnownKeys(text, ['baseUrl', 'model', 'apiKey'], 'text')
    patch.text = {}
    if (text['baseUrl'] !== undefined) {
      patch.text.baseUrl = boundedString(text['baseUrl'], 'Base URL', MAX_BASE_URL_LENGTH)
    }
    if (text['model'] !== undefined) {
      patch.text.model = boundedString(text['model'], '模型名', MAX_MODEL_LENGTH)
    }
    if (text['apiKey'] !== undefined) {
      patch.text.apiKey = validateSecretValue(text['apiKey'])
    }
  }

  if (root['image'] !== undefined) {
    const image = asRecord(root['image'], '设置项 image')
    assertKnownKeys(image, ['apiKey'], 'image')
    patch.image = {}
    if (image['apiKey'] !== undefined) {
      patch.image.apiKey = validateSecretValue(image['apiKey'])
    }
  }

  if (root['reader'] !== undefined) {
    const reader = asRecord(root['reader'], '设置项 reader')
    assertKnownKeys(reader, ['fontSize', 'nightMode', 'pinyinVisible'], 'reader')
    patch.reader = {}
    const fontSize = reader['fontSize']
    if (fontSize !== undefined) {
      if (typeof fontSize !== 'string' || !(FONT_SIZES as readonly string[]).includes(fontSize)) {
        throw invalidInput('阅读器字号只能是 s、m 或 l')
      }
      patch.reader.fontSize = fontSize as ReaderFontSize
    }
    if (reader['nightMode'] !== undefined) {
      patch.reader.nightMode = requireBoolean(reader['nightMode'], '夜间模式')
    }
    if (reader['pinyinVisible'] !== undefined) {
      patch.reader.pinyinVisible = requireBoolean(reader['pinyinVisible'], '拼音显隐')
    }
  }

  return patch
}

/** 密钥三态：`null` 清除、省略保持、非空字符串整体覆盖。 */
function validateSecretValue(value: unknown): string | null {
  if (value === null) {
    return null
  }
  if (typeof value !== 'string') {
    throw invalidInput('密钥必须是字符串或 null')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    throw invalidInput('密钥不能为空字符串；如需清除请传 null')
  }
  if (Array.from(trimmed).length > MAX_API_KEY_LENGTH) {
    throw invalidInput('密钥过长')
  }
  return trimmed
}

function boundedString(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw invalidInput(`${label}必须是字符串`)
  }
  const trimmed = value.trim()
  if (Array.from(trimmed).length > maxLength) {
    throw invalidInput(`${label}过长`)
  }
  return trimmed
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw invalidInput(`${label}必须是布尔值`)
  }
  return value
}

/** `settings:test-text`：草稿三字段皆可选；留白视为未填（回退已保存值）。 */
function validateTextTest(payload: unknown): TextTestInput {
  if (payload === undefined || payload === null) {
    return {}
  }
  const record = asRecord(payload, '测试连接入参')
  assertKnownKeys(record, ['baseUrl', 'model', 'apiKey'], '测试连接入参')
  const draft: TextTestInput = {}
  const baseUrl = optionalDraftString(record['baseUrl'], 'Base URL', MAX_BASE_URL_LENGTH)
  if (baseUrl !== undefined) {
    draft.baseUrl = baseUrl
  }
  const model = optionalDraftString(record['model'], '模型名', MAX_MODEL_LENGTH)
  if (model !== undefined) {
    draft.model = model
  }
  const apiKey = optionalDraftString(record['apiKey'], '密钥', MAX_API_KEY_LENGTH)
  if (apiKey !== undefined) {
    draft.apiKey = apiKey
  }
  return draft
}

/** `settings:test-image`：必须显式确认花费；密钥可选。 */
function validateImageTest(payload: unknown): ImageTestInput {
  const record = asRecord(payload, '测试图像入参')
  if (record['acknowledgeCost'] !== true) {
    throw invalidInput('测试图像生成需要先确认花费')
  }
  assertKnownKeys(record, ['apiKey', 'acknowledgeCost'], '测试图像入参')
  const draftKey = optionalDraftString(record['apiKey'], '密钥', MAX_API_KEY_LENGTH)
  return draftKey === undefined
    ? { acknowledgeCost: true }
    : { acknowledgeCost: true, apiKey: draftKey }
}

/** 草稿字段：缺省或留白 → `undefined`；其余按字符串与长度校验。 */
function optionalDraftString(value: unknown, label: string, maxLength: number): string | undefined {
  if (value === undefined) {
    return undefined
  }
  const trimmed = boundedString(value, label, maxLength)
  return trimmed.length === 0 ? undefined : trimmed
}

/**
 * 通道 → 校验器。`Record<InvokeChannel, …>` 让漏掉任何通道都成为编译错误，
 * 与 11 号票的 `IPC_CHANNELS` 一一对应。
 */
const VALIDATORS: { [C in InvokeChannel]: (payload: unknown) => InvokeInput<C> } = {
  'story:generate': validateGenerate,
  'story:retry-generation': (payload) => validateGenerationId(payload, '生成会话参数'),
  'story:retry-illustration': (payload) => validateIllustrationCommand(payload, '插图操作参数'),
  'story:skip-illustration': (payload) => validateIllustrationCommand(payload, '插图操作参数'),
  'story:cancel-generation': (payload) => validateGenerationId(payload, '生成会话参数'),
  'story:list': validateStoryList,
  'story:load': (payload) => validateStoryId(payload, '故事读取参数'),
  'story:delete': (payload) => validateStoryId(payload, '故事删除参数'),
  'story:get-active-generation': (payload) => {
    validateNoInput(payload)
    return undefined
  },
  'library:export': (payload) => {
    validateNoInput(payload)
    return undefined
  },
  'library:import': (payload) => {
    validateNoInput(payload)
    return undefined
  },
  'story:build-print-document': validateBuildPrintDocument,
  'print:run': validatePrintRun,
  'settings:get': (payload) => {
    validateNoInput(payload)
    return undefined
  },
  'settings:update': validateSettingsPatch,
  'settings:test-text': validateTextTest,
  'settings:test-image': validateImageTest,
}

/** 通道 → 校验器的唯一入口；每个通道的输出严格对应 `IpcInvokeMap`。 */
export function validateInvokePayload<C extends InvokeChannel>(
  channel: C,
  payload: unknown,
): InvokeInput<C> {
  return VALIDATORS[channel](payload)
}
