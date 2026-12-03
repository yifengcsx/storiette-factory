import type { ErrorCode, StorySummary } from '@core/contracts'
import { formatLocalDate } from '@core/contracts/dates'

/**
 * 书架的可判定逻辑：标签选择、空态判定、错误文案与卡片显示字段。
 * 组件只负责渲染，便于在没有渲染层测试层的前提下用纯函数锁定行为。
 */

/**
 * 点击标签 chips：点同一标签取消筛选（返回 null），点其他标签切换筛选。
 * 筛选本身由 `story:list({ tag })` 交给 SQLite JSON1，不在前端过滤。
 */
export function toggleTagSelection(current: string | null, tag: string): string | null {
  return current === tag ? null : tag
}

export type LibraryEmptyState = 'empty-library' | 'empty-filter' | null

/**
 * 两种空状态的判定：`list()` 返回空且无筛选 → 故事库为空；
 * 有筛选 → 筛选无结果。两条文案与动作不同，不能合并。
 */
export function resolveLibraryEmptyState(
  storyCount: number,
  activeTag: string | null,
): LibraryEmptyState {
  if (storyCount > 0) {
    return null
  }
  return activeTag === null ? 'empty-library' : 'empty-filter'
}

export interface LibraryErrorText {
  title: string
  detail: string
}

/**
 * 读取失败时的中文文案。E_DB 用固定「故事库读取失败」；其余错误
 * 收敛为通用提示。错误码、堆栈与路径一律不进界面（spec §6.3）。
 */
export function libraryErrorText(code: ErrorCode | null): LibraryErrorText {
  if (code === 'E_DB') {
    return {
      title: '故事库读取失败',
      detail: '本地故事库暂时无法读取，请稍后重试。',
    }
  }
  return {
    title: '故事库暂时无法读取',
    detail: '请稍后重试；若问题持续，请重新启动应用。',
  }
}

/**
 * 删除失败的内联文案。E_DB 用固定文案；其余（含 E_NOT_FOUND）收敛为
 * 安全通用提示。两处都明确「故事仍在书架上」，错误码与路径一律不进界面。
 */
export function deleteErrorText(code: ErrorCode | null): string {
  if (code === 'E_DB') {
    return '删除失败：本地故事库暂时不可用，故事仍在书架上。'
  }
  return '删除没有完成，故事仍在书架上，请稍后重试。'
}

/** 卡片显示字段；顺序保持后端 `created_at DESC`，前端不重排。 */
export interface StoryCardView {
  id: string
  title: string
  mainTag: string
  subTags: readonly string[]
  coverUrl: string
  metaText: string
}

/**
 * 卡片五字段中的可判定部分：字数 + 生成日期（`formatLocalDate`，
 * 不用 `toLocaleDateString`，避免 ICU 差异与非 `YYYY-MM-DD` 形状）。
 */
export function toStoryCard(story: StorySummary): StoryCardView {
  return {
    id: story.id,
    title: story.title,
    mainTag: story.mainTag,
    subTags: story.subTags,
    coverUrl: story.coverUrl,
    metaText: `${story.wordCount} 字 · ${formatLocalDate(new Date(story.createdAt))}`,
  }
}
