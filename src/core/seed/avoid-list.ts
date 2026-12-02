import type { AvoidListEntry, RecentStoryForDedup } from './types'

/** spec §4.8：避免清单取最近 5 篇。 */
export const AVOID_LIST_LIMIT = 5

/**
 * 把最近故事投影为 `{ title, one_liner, main_tag, ending_form }`。
 *
 * 调用方按 `created_at DESC` 传入；本函数取前 5 条、不排序、不修改输入。
 * 不校验合规性（spec §4.8 明确这是提示词约束）。
 */
export function buildAvoidList(recent: readonly RecentStoryForDedup[]): AvoidListEntry[] {
  return recent.slice(0, AVOID_LIST_LIMIT).map((story) => ({
    title: story.title,
    one_liner: story.one_liner,
    main_tag: story.main_tag,
    ending_form: story.ending_form,
  }))
}
