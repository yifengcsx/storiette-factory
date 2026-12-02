import { MOTIF_CLUSTERS, THEME_TAGS, type MotifClusterName, type ThemeTagName } from '../rules/tags'
import { CHARACTER_POOL, OBJECT_POOL, SCENE_POOL } from './pools'
import type { Seed } from './types'

/** 采样入参：随机源由调用方注入（DT10），生产用 `Math.random`。 */
export interface SampleSeedInput {
  /** 最近 5 篇的主标签，按 created_at DESC；重复项去重后剔除。 */
  recentMainTags: readonly string[]
  /** [0, 1)，测试注入确定性序列。 */
  rng: () => number
}

interface CandidateCluster {
  readonly name: MotifClusterName
  readonly candidates: readonly ThemeTagName[]
}

const THEME_TAG_NAMES: readonly ThemeTagName[] = THEME_TAGS.map((tag) => tag.name)

/**
 * `Math.floor(rng() * len)` 取下标；对 `rng()` 返回 1 或负值做 clamp，
 * 避免越界取到 undefined。
 */
function pick<T>(items: readonly T[], rng: () => number): T {
  const index = Math.floor(rng() * items.length)
  const clamped = Math.min(Math.max(index, 0), items.length - 1)
  return items[clamped] as T
}

/**
 * 五簇等权：先选簇、再簇内均匀。
 *
 * 剔除 `recentMainTags`（去重）后，被剔空的簇从候选簇集合中移除，其余簇
 * 仍等权；全部簇都空时（护栏，正常入参最多 5 条时不可达）回退全体 25 标签均匀。
 * 调用方应只传最近 5 篇；若传入更多，所有不同标签都参与剔除。
 * 角色/场景/物件不参与剔除。
 */
function pickMainTag(recentMainTags: readonly string[], rng: () => number): ThemeTagName {
  const excluded = new Set(recentMainTags)
  const candidateClusters: CandidateCluster[] = MOTIF_CLUSTERS.map((cluster): CandidateCluster => ({
    name: cluster.name,
    candidates: [...cluster.tags].filter((tag) => !excluded.has(tag)),
  })).filter((cluster) => cluster.candidates.length > 0)

  if (candidateClusters.length === 0) {
    return pick(THEME_TAG_NAMES, rng)
  }

  const cluster = pick(candidateClusters, rng)
  return pick(cluster.candidates, rng)
}

/**
 * spec §4.7：角色、场景、物件各均匀抽 1 个，不额外排除最近使用项。
 * rng 按 Seed 字段顺序消费：main_tag → character → scene → object。
 */
export function sampleSeed(input: SampleSeedInput): Seed {
  const { recentMainTags, rng } = input

  return {
    main_tag: pickMainTag(recentMainTags, rng),
    character: pick(CHARACTER_POOL, rng),
    scene: pick(SCENE_POOL, rng),
    object: pick(OBJECT_POOL, rng),
  }
}
