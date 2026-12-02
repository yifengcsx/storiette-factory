import type { StoryDigest } from '../contracts/types'

/** 06 §3.3–3.4：避免清单取最近 5 篇。 */
export const AVOID_LIST_LIMIT = 5

/**
 * 避免清单条目与 contracts 的 `StoryDigest` 同形。
 *
 * 仓库 `recent(5)` 的结果可直接透传；15 号票的 `buildAvoidList` 复用本别名，
 * 不再另立一套字段名。
 */
export type AvoidListEntry = StoryDigest

/**
 * 06 §3.3–3.4 的编号清单：`1. 《标题》｜一句话梗概｜主标签：…｜结局：…`。
 *
 * 调用方按 `created_at DESC` 传入；本函数不排序，只取前 5 条。
 * 空清单返回空串，让模板整段省略，避免「避免清单：」空段落。
 */
export function formatAvoidList(entries: readonly AvoidListEntry[]): string {
  return entries
    .slice(0, AVOID_LIST_LIMIT)
    .map(
      (entry, index) =>
        `${index + 1}. 《${entry.title}》｜${entry.oneLiner}｜主标签：${entry.mainTag}｜结局：${entry.endingForm}`,
    )
    .join('\n')
}
