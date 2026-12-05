import type { AgeBand, CreativeSeed, SelfCheck, StoryRecord } from '../contracts/types'
import { countCjkHan } from '../validation/cjk-count'
import { isSafePathSegment, normalizeArchiveEntryName } from './path-safety'

/**
 * 库导出包清单（spec §2.6、22 号票）。
 *
 * 导出侧的类型保持 JSON 的 snake_case；导入侧只做类型/形状校验（S16），
 * 重算 `word_count` 并忽略清单里的旧值，未知字段一律忽略。
 */

export const MANIFEST_FORMAT_VERSION = 1
export const MANIFEST_APP = 'storiette-factory'
export const APP_VERSION = '1.1.0'

export interface ManifestIllustration {
  scene_index: number
  after_paragraph: number
  description: string
  file: string
}

export interface ManifestStory {
  id: string
  created_at: string
  age_band: string
  mode: string
  inspiration: string | null
  seed: { main_tag: string; character: string; scene: string; object: string } | null
  title: string
  one_liner: string
  paragraphs: string[]
  visual_anchor: string
  main_tag: string
  sub_tags: string[]
  ending_form: string
  word_count: number
  /** 随机惊喜的主题方向；无方向或旧包时省略（spec §4）。 */
  preferred_tags?: string[]
  text_model: string
  image_model: string
  prompt_version: string
  self_check: unknown
  illustrations: ManifestIllustration[]
}

export interface Manifest {
  format_version: number
  app: string
  app_version: string
  exported_at: string
  stories: ManifestStory[]
}

/** 清单级失败：`format` 走 `E_IMPORT_FORMAT`，`version` 走 `E_IMPORT_VERSION`。 */
export type ManifestFailure = 'format' | 'version'

export type ParseManifestResult =
  | { readonly ok: true; readonly stories: readonly unknown[] }
  | { readonly ok: false; readonly error: ManifestFailure }

/** 解析后可直接落库的插图：`fileName` 已从 `images/<storyId>/` 中取出。 */
export interface ParsedIllustration {
  sceneIndex: number
  afterParagraph: number
  description: string
  fileName: string
}

export type ParseStoryResult =
  | { readonly ok: true; readonly story: StoryRecord; readonly illustrations: ParsedIllustration[] }
  | { readonly ok: false; readonly reason: string }

/** 导入接受三种新带与只读旧值 8–10（旧包备份恢复）。 */
const ARCHIVE_AGE_BANDS: readonly AgeBand[] = ['6-7', '8-9', '10-12', '8-10']

/** 把清单里的 `age_band` 收窄为 `AgeBand`（未知值仍由调用方报非法）。 */
function isArchiveAgeBand(value: unknown): value is AgeBand {
  return typeof value === 'string' && ARCHIVE_AGE_BANDS.includes(value as AgeBand)
}

/**
 * 清单级校验（spec §2.6 的顺序）：`format_version` 缺失/非法 → `format`，
 * 高于当前版本 → `version`，`stories` 不是数组 → `format`。
 */
export function parseManifest(json: unknown): ParseManifestResult {
  if (!isRecord(json)) {
    return { ok: false, error: 'format' }
  }
  const version = json['format_version']
  if (
    typeof version !== 'number' ||
    !Number.isFinite(version) ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    return { ok: false, error: 'format' }
  }
  if (version > MANIFEST_FORMAT_VERSION) {
    return { ok: false, error: 'version' }
  }
  const stories = json['stories']
  if (!Array.isArray(stories)) {
    return { ok: false, error: 'format' }
  }
  return { ok: true, stories }
}

/** 逐篇校验：只影响该篇，失败返回中文原因（供 warnings 使用）。 */
export function parseManifestStory(value: unknown): ParseStoryResult {
  if (!isRecord(value)) {
    return { ok: false, reason: '故事条目不是对象' }
  }

  const id = value['id']
  if (typeof id !== 'string' || !isSafePathSegment(id)) {
    return { ok: false, reason: '字段 id 缺失或非法' }
  }
  const ageBand = value['age_band']
  if (!isArchiveAgeBand(ageBand)) {
    return { ok: false, reason: '字段 age_band 非法' }
  }
  const mode = value['mode']
  if (mode !== 'surprise' && mode !== 'inspiration') {
    return { ok: false, reason: '字段 mode 非法' }
  }

  const stringFields = [
    'created_at',
    'title',
    'one_liner',
    'visual_anchor',
    'text_model',
    'image_model',
    'prompt_version',
  ] as const
  for (const field of stringFields) {
    if (!isNonEmptyString(value[field])) {
      return { ok: false, reason: `字段 ${field} 缺失或不是非空字符串` }
    }
  }

  const paragraphs = value['paragraphs']
  if (
    !Array.isArray(paragraphs) ||
    paragraphs.length === 0 ||
    !paragraphs.every((paragraph) => isNonEmptyString(paragraph))
  ) {
    return { ok: false, reason: '字段 paragraphs 缺失或不是非空字符串数组' }
  }

  // S16：标签与结局只校验类型与非空，不强制当前 25/8 枚举。
  if (!isNonEmptyString(value['main_tag'])) {
    return { ok: false, reason: '字段 main_tag 缺失或不是非空字符串' }
  }
  if (!isStringArray(value['sub_tags'])) {
    return { ok: false, reason: '字段 sub_tags 缺失或不是字符串数组' }
  }
  if (!isNonEmptyString(value['ending_form'])) {
    return { ok: false, reason: '字段 ending_form 缺失或不是非空字符串' }
  }

  const wordCount = value['word_count']
  if (typeof wordCount !== 'number' || !Number.isInteger(wordCount) || wordCount < 0) {
    return { ok: false, reason: '字段 word_count 缺失或不是非负整数' }
  }

  const selfCheck = value['self_check']
  if (!isRecord(selfCheck)) {
    return { ok: false, reason: '字段 self_check 缺失或不是对象' }
  }

  const inspiration = value['inspiration'] ?? null
  if (inspiration !== null && typeof inspiration !== 'string') {
    return { ok: false, reason: '字段 inspiration 必须是字符串或 null' }
  }

  const seed = parseSeed(value['seed'])
  if (seed === undefined) {
    return { ok: false, reason: '字段 seed 形状非法' }
  }

  // 可选方向字段：缺失/null → null；存在时必须是字符串数组（不强制 25 标签枚举）。
  const preferredTags = value['preferred_tags'] ?? null
  if (preferredTags !== null && !isStringArray(preferredTags)) {
    return { ok: false, reason: '字段 preferred_tags 缺失或不是字符串数组' }
  }

  const illustrations = parseIllustrations(value['illustrations'], id)
  if (typeof illustrations === 'string') {
    return { ok: false, reason: illustrations }
  }

  return {
    ok: true,
    story: {
      id,
      createdAt: value['created_at'] as string,
      ageBand,
      mode,
      inspiration,
      seed,
      title: value['title'] as string,
      oneLiner: value['one_liner'] as string,
      paragraphs: paragraphs as string[],
      visualAnchor: value['visual_anchor'] as string,
      mainTag: value['main_tag'] as string,
      subTags: value['sub_tags'] as string[],
      endingForm: value['ending_form'] as string,
      // 重算 CJK 字数，忽略清单里的值（S16）。
      wordCount: countCjkHan((paragraphs as string[]).join('')),
      textModel: value['text_model'] as string,
      imageModel: value['image_model'] as string,
      promptVersion: value['prompt_version'] as string,
      preferredTags: preferredTags === null ? null : [...preferredTags],
      // 自检只作诊断原样携带，不参与导入校验。
      selfCheck: selfCheck as unknown as SelfCheck,
    },
    illustrations,
  }
}

/** 缺失返回 `null`，形状非法返回 `undefined`。 */
function parseSeed(value: unknown): CreativeSeed | null | undefined {
  if (value === undefined || value === null) {
    return null
  }
  if (!isRecord(value)) {
    return undefined
  }
  const mainTag = value['main_tag']
  const character = value['character']
  const scene = value['scene']
  const object = value['object']
  if (
    !isNonEmptyString(mainTag) ||
    !isNonEmptyString(character) ||
    !isNonEmptyString(scene) ||
    !isNonEmptyString(object)
  ) {
    return undefined
  }
  return { mainTag, character, scene, object }
}

/** 成功返回插图数组，失败返回中文原因。 */
function parseIllustrations(value: unknown, storyId: string): ParsedIllustration[] | string {
  if (!Array.isArray(value)) {
    return '缺少必需字段 illustrations'
  }
  if (value.length === 0) {
    return '插图至少需要 1 张'
  }

  const prefix = `images/${storyId}/`
  const sceneIndexes = new Set<number>()
  const anchors = new Set<number>()
  const parsed: ParsedIllustration[] = []

  for (const entry of value) {
    if (!isRecord(entry)) {
      return '插图条目不是对象'
    }
    const sceneIndex = entry['scene_index']
    const afterParagraph = entry['after_paragraph']
    if (!isNonNegativeInteger(sceneIndex)) {
      return '插图 scene_index 不是非负整数'
    }
    if (!isNonNegativeInteger(afterParagraph)) {
      return '插图 after_paragraph 不是非负整数'
    }
    if (sceneIndexes.has(sceneIndex)) {
      return '插图 scene_index 重复'
    }
    if (anchors.has(afterParagraph)) {
      return '插图 after_paragraph 重复'
    }
    if (!isNonEmptyString(entry['description'])) {
      return '插图 description 缺失或不是非空字符串'
    }
    const file = entry['file']
    if (typeof file !== 'string') {
      return '插图 file 缺失或不是字符串'
    }
    const normalized = normalizeArchiveEntryName(file)
    if (normalized === null || !normalized.startsWith(prefix)) {
      return '插图 file 不在 images/<storyId>/ 下'
    }
    const fileName = normalized.slice(prefix.length)
    if (!isSafePathSegment(fileName) || fileName.includes('/')) {
      return '插图 file 文件名非法'
    }
    sceneIndexes.add(sceneIndex)
    anchors.add(afterParagraph)
    parsed.push({ sceneIndex, afterParagraph, description: entry['description'], fileName })
  }

  return parsed.sort((left, right) => left.sceneIndex - right.sceneIndex)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => isNonEmptyString(item))
}
