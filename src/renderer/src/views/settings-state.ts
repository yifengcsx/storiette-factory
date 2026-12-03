import type {
  ErrorCode,
  LibraryExportResult,
  LibraryImportResult,
  SecretKeyView,
  SettingsPatch,
  SettingsView,
} from '@core/contracts'

/**
 * 设置页的可判定逻辑：草稿与已保存值分离、API Key 三态、表单校验、
 * 缺项与警告文案、导入导出反馈。组件只负责渲染，便于在没有组件测试层
 * 的前提下用纯函数锁定行为（与 `library-state.ts` 同一策略）。
 *
 * 密钥安全边界（ADR-0002）：草稿只保存「未改动 / 新值 / 清除」，永远
 * 不持有已保存的明文或密文；提示文案只来自后端 `hint`。
 */

/** API Key 三态：省略=保持、字符串=整体覆盖、`null`=清除（spec §2.4）。 */
export type KeyDraft =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'replace'; readonly value: string }
  | { readonly kind: 'clear' }

export const UNCHANGED_KEY: KeyDraft = { kind: 'unchanged' }

/** 设置页草稿：只含本页字段，阅读器偏好等不经过这里。 */
export interface SettingsDraft {
  baseUrl: string
  model: string
  textKey: KeyDraft
  imageKey: KeyDraft
}

/** `settings:get` → 初始草稿：只填 Base URL 与模型名，密钥绝不回填。 */
export function draftFromView(view: SettingsView): SettingsDraft {
  return {
    baseUrl: view.text.baseUrl,
    model: view.text.model,
    textKey: UNCHANGED_KEY,
    imageKey: UNCHANGED_KEY,
  }
}

/**
 * 输入框内容 + 是否点过「清除」→ 密钥三态。
 * 输入非空时以新值覆盖；输入为空时清除标记才生效。
 */
export function resolveKeyDraft(input: string, clearing: boolean): KeyDraft {
  if (input.length > 0) {
    return { kind: 'replace', value: input }
  }
  return clearing ? { kind: 'clear' } : UNCHANGED_KEY
}

/**
 * 组装 `SettingsPatch`：只含 text/image；密钥三态决定 apiKey 字段的
 * 有/无。文本字段总是显式提交（保存即覆盖），留白 trim。
 */
export function assembleSettingsPatch(draft: SettingsDraft): SettingsPatch {
  const text: NonNullable<SettingsPatch['text']> = {
    baseUrl: draft.baseUrl.trim(),
    model: draft.model.trim(),
  }
  if (draft.textKey.kind === 'clear') {
    text.apiKey = null
  } else if (draft.textKey.kind === 'replace' && draft.textKey.value.trim().length > 0) {
    text.apiKey = draft.textKey.value.trim()
  }

  const image: NonNullable<SettingsPatch['image']> = {}
  if (draft.imageKey.kind === 'clear') {
    image.apiKey = null
  } else if (draft.imageKey.kind === 'replace' && draft.imageKey.value.trim().length > 0) {
    image.apiKey = draft.imageKey.value.trim()
  }

  return { text, image }
}

/** 就地字段错误；空对象表示通过。 */
export interface SettingsDraftErrors {
  baseUrl?: string
  model?: string
  textKey?: string
  imageKey?: string
}

/**
 * 保存前校验（spec §7.5）：Base URL 留空允许、非空只能是 http(s)；
 * 模型名必填；密钥新值不能是空白串（清除必须走显式按钮）。
 * 校验失败时不发 IPC。
 */
export function validateSettingsDraft(draft: SettingsDraft): SettingsDraftErrors {
  const errors: SettingsDraftErrors = {}
  const baseUrl = draft.baseUrl.trim()
  if (baseUrl.length > 0 && !isHttpUrl(baseUrl)) {
    errors.baseUrl = 'Base URL 需为 http:// 或 https:// 地址'
  }
  if (draft.model.trim().length === 0) {
    errors.model = '请填写模型名'
  }
  if (draft.textKey.kind === 'replace' && draft.textKey.value.trim().length === 0) {
    errors.textKey = '密钥不能为空；如需清除请点「清除」'
  }
  if (draft.imageKey.kind === 'replace' && draft.imageKey.value.trim().length === 0) {
    errors.imageKey = '密钥不能为空；如需清除请点「清除」'
  }
  return errors
}

export function hasDraftErrors(errors: SettingsDraftErrors): boolean {
  return Object.keys(errors).length > 0
}

/** 仅接受 http/https 的绝对地址；留空由调用方另行处理。 */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** 设置键 → 界面字段名；未知键不泄露内部名称。 */
const MISSING_LABELS: Readonly<Record<string, string>> = {
  'text.baseUrl': 'Base URL',
  'text.model': '模型名',
  'text.apiKey': '文本 API Key',
  'image.dashscopeApiKey': '百炼图像密钥',
}

/**
 * `E_CONFIG_MISSING.details.missing` → 「请先填写：…」。
 * 缺项顺序沿用后端数组；形状不符时返回 null，由调用方退回后端 message。
 */
export function describeMissingSettings(details: unknown): string | null {
  if (typeof details !== 'object' || details === null) {
    return null
  }
  const missing = (details as { missing?: unknown }).missing
  if (!Array.isArray(missing)) {
    return null
  }
  const labels: string[] = []
  for (const item of missing) {
    if (typeof item !== 'string') {
      continue
    }
    const label = MISSING_LABELS[item] ?? '相关设置项'
    if (!labels.includes(label)) {
      labels.push(label)
    }
  }
  return labels.length === 0 ? null : `请先填写：${labels.join('、')}`
}

/** 密钥占位文案：已配置只显示后端尾号提示，绝不回显明文/密文。 */
export function keyHintText(key: SecretKeyView): string {
  return key.configured ? `已配置（${key.hint}）` : '未配置'
}

export interface SettingsWarning {
  id: 'storage' | 'text-key' | 'image-key'
  text: string
}

/**
 * 常驻警告（spec §7.5）：存储不可用与密钥不可读可同时出现。
 * 文案只描述状态与动作，不含任何密钥内容。
 */
export function settingsWarnings(view: SettingsView): SettingsWarning[] {
  const warnings: SettingsWarning[] = []
  if (view.secretStorage === 'unavailable') {
    warnings.push({
      id: 'storage',
      text: '系统密钥存储不可用：密钥只保存在本次运行的内存中，每次启动都需要重新输入。',
    })
  }
  if (view.text.key.warning === 'unreadable') {
    warnings.push({
      id: 'text-key',
      text: '文本接口密钥无法读取，已视为未配置，请重新输入。',
    })
  }
  if (view.image.key.warning === 'unreadable') {
    warnings.push({
      id: 'image-key',
      text: '百炼图像密钥无法读取，已视为未配置，请重新输入。',
    })
  }
  return warnings
}

/** 导出/导入成功反馈；失败走 `archiveErrorText`，两者样式不同。 */
export interface ArchiveFeedback {
  title: string
  lines: string[]
}

/**
 * 导出反馈：`cancelled` 不是错误，返回 null 由组件清空提示；
 * `done` 的故事数、插图数与保存路径来自 main 的结果。
 */
export function summarizeExport(result: LibraryExportResult): ArchiveFeedback | null {
  if (result.status === 'cancelled') {
    return null
  }
  return {
    title: '导出完成',
    lines: [
      `故事 ${result.storyCount} 篇 · 插图 ${result.illustrationCount} 张`,
      `保存到 ${result.filePath}`,
    ],
  }
}

export interface ImportFeedback {
  title: string
  /** imported / skipped / failed 用同一分隔符排成一行。 */
  counts: string
  warnings: string[]
  /** 只有真正导入成功才需要书架刷新（DT13）。 */
  refreshLibrary: boolean
}

/** 导入反馈：`cancelled` 不是错误；warnings 原样交给可展开列表。 */
export function summarizeImport(result: LibraryImportResult): ImportFeedback | null {
  if (result.status === 'cancelled') {
    return null
  }
  return {
    title: result.failed > 0 ? '导入完成（部分故事未导入）' : '导入完成',
    counts: `导入 ${result.imported} 篇 · 跳过 ${result.skipped} 篇 · 失败 ${result.failed} 篇`,
    warnings: result.warnings,
    refreshLibrary: result.imported > 0,
  }
}

/** 导入/导出失败的中文兜底；错误码本身不进界面。 */
const ARCHIVE_ERROR_TEXT: Readonly<Partial<Record<ErrorCode, string>>> = {
  E_EXPORT_IO: '导出故事库失败，请检查保存位置后重试。',
  E_IMPORT_IO: '读取导入包失败，请确认文件完整后重试。',
  E_IMPORT_FORMAT: '导入包格式损坏，无法导入。',
  E_IMPORT_VERSION: '导入包版本高于当前应用支持的版本，请升级应用后重试。',
  E_DB: '故事库读写失败，请稍后重试。',
}

export function archiveErrorText(code: ErrorCode | null): string {
  const mapped = code === null ? undefined : ARCHIVE_ERROR_TEXT[code]
  return mapped ?? '操作失败，请稍后重试。'
}

/**
 * 拟展示的错误消息白名单：保留后端已脱敏的中文消息，但拒绝密文、
 * 密钥形状、绝对路径与堆栈（ADR-0002、spec §6.3）。
 */
const UNSAFE_MESSAGE =
  /(?:enc:v1:|sk-[A-Za-z0-9]|[A-Za-z]:\\|\/(?:Users|home|private|var|tmp)\/|\n\s+at\s|\bError:)/

export function safeErrorMessage(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') {
    return fallback
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0 || UNSAFE_MESSAGE.test(trimmed)) {
    return fallback
  }
  return trimmed
}
