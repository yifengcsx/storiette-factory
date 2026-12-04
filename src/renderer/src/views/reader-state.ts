import type { AgeBand, ErrorCode, ReaderFontSize, SettingsPatch, StoryImage } from '@core/contracts'

/**
 * 阅读器的可判定逻辑（spec §7.4）：字号映射、插图锚点穿插、偏好补丁与
 * 中文错误文案。组件只做渲染与接线，不引入组件测试层（29 号票）。
 */

export const DEFAULT_READER_FONT_SIZE: ReaderFontSize = 'm'

/** 07 规格：小 21 / 中 24 / 大 28 px。 */
export const READER_FONT_SIZE_PX: Record<ReaderFontSize, number> = {
  s: 21,
  m: 24,
  l: 28,
}

export function readerFontSizePx(size: ReaderFontSize): number {
  return READER_FONT_SIZE_PX[size]
}

export type ReaderBlock =
  | { kind: 'paragraph'; paragraphIndex: number; text: string }
  | { kind: 'illustration'; sceneIndex: number; afterParagraph: number; url: string }

/**
 * 段落与插图按 `afterParagraph`（1 起）交错：遍历段落，紧跟在第 N 段后插入
 * 锚点为 N 的插图；同一锚点至多一张（schema 唯一约束），这里按 sceneIndex
 * 兜底排序。没有对应段落的插图不渲染，与打印稿投影保持一致。
 */
export function buildReaderBlocks(
  paragraphs: readonly string[],
  images: readonly StoryImage[],
): ReaderBlock[] {
  const imagesByAnchor = new Map<number, StoryImage[]>()
  for (const image of images) {
    const bucket = imagesByAnchor.get(image.afterParagraph) ?? []
    bucket.push(image)
    imagesByAnchor.set(image.afterParagraph, bucket)
  }

  const blocks: ReaderBlock[] = []
  paragraphs.forEach((text, paragraphIndex) => {
    blocks.push({ kind: 'paragraph', paragraphIndex, text })
    const anchored = imagesByAnchor.get(paragraphIndex + 1)
    if (anchored === undefined) {
      return
    }
    for (const image of [...anchored].sort((left, right) => left.sceneIndex - right.sceneIndex)) {
      blocks.push({
        kind: 'illustration',
        sceneIndex: image.sceneIndex,
        afterParagraph: image.afterParagraph,
        url: image.url,
      })
    }
  })
  return blocks
}
export interface ReaderToggleResult {
  next: boolean
  patch: SettingsPatch
}

/**
 * 切换即写库：返回新状态与 `settings:update` 补丁，组件做乐观更新，
 * 失败时用 `next` 的反值回滚（不读库、不加「保存」按钮）。
 */
export function togglePinyin(current: boolean): ReaderToggleResult {
  const next = !current
  return { next, patch: { reader: { pinyinVisible: next } } }
}

export function toggleNight(current: boolean): ReaderToggleResult {
  const next = !current
  return { next, patch: { reader: { nightMode: next } } }
}

export function selectFontSize(size: ReaderFontSize): SettingsPatch {
  return { reader: { fontSize: size } }
}

const AGE_BAND_LABELS: Record<AgeBand, string> = {
  '6-7': '6–7 岁',
  '8-9': '8–9 岁',
  '10-12': '10–12 岁',
  '8-10': '8–10 岁',
}

export interface ReaderMetaSource {
  ageBand: AgeBand
  mainTag: string
  subTags: readonly string[]
  wordCount: number
}

/** 题头元信息：年龄带 · 主标签 · 辅标签 · 约 N 字（与 07 样张一致）。 */
export function readerMetaText(detail: ReaderMetaSource): string {
  return [
    AGE_BAND_LABELS[detail.ageBand],
    detail.mainTag,
    ...detail.subTags,
    `约 ${detail.wordCount} 字`,
  ].join(' · ')
}

export interface ReaderErrorText {
  title: string
  detail: string
}

/**
 * 加载失败的中文文案。只按错误码给出可展示提示；错误码、堆栈与路径
 * 一律不进界面（spec §6.3）。
 */
export function readerLoadErrorText(code: ErrorCode | null): ReaderErrorText {
  if (code === 'E_NOT_FOUND') {
    return {
      title: '故事不存在',
      detail: '这篇故事可能已被删除，返回书架看看其他故事吧。',
    }
  }
  return {
    title: '故事暂时打不开',
    detail: '请稍后重试；若问题持续，请重新启动应用。',
  }
}
