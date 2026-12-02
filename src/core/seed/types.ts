import type { ThemeTagName } from '../rules/tags'

/**
 * spec §4.7 的种子对象。字段名用 spec 的 JSON 命名（`main_tag`），
 * 与 `contracts/types.ts` 的 `CreativeSeed`（camelCase）分属两层，不混用。
 */
export interface Seed {
  main_tag: ThemeTagName
  character: string
  scene: string
  object: string
}

/**
 * 去重所需的最近故事摘要（spec §4.8）。
 *
 * 23 号票从 StoryRecord 投影；字段名与 spec 的 `one_liner` / `ending_form`
 * 一致。若未来 StorySummary 不含 `one_liner`，仍在 23 投影，不扩 IPC。
 */
export interface RecentStoryForDedup {
  title: string
  one_liner: string
  main_tag: string
  ending_form: string
}

/**
 * 交给提示词的避免清单条目：固定四项（spec §4.8）。
 *
 * 字段名按 spec 的 `one_liner` / `ending_form`；13 号票的 `formatAvoidList`
 * 接收 camelCase 的 `StoryDigest`，两者由 23 号票在编排层桥接。
 */
export interface AvoidListEntry {
  title: string
  one_liner: string
  main_tag: string
  ending_form: string
}
