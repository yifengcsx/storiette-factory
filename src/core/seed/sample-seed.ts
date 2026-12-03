import type { AgeBand, ProtagonistType } from '../contracts/types'
import { MOTIF_CLUSTERS, THEME_TAGS, type MotifClusterName, type ThemeTagName } from '../rules/tags'
import {
  ANIMAL_CHARACTER_POOL,
  CHARACTER_POOL,
  HUMAN_CHARACTER_POOL,
  OBJECT_POOL,
  SCENE_POOL,
} from './pools'
import type { Seed } from './types'

/** 采样入参：随机源由调用方注入（DT10），生产用 `Math.random`。 */
export interface SampleSeedInput {
  /** 当前年龄带：决定五簇权重与随机主标签池的排除项。 */
  ageBand: AgeBand
  /** 最近 5 篇的主标签，按 created_at DESC；重复项去重后剔除。 */
  recentMainTags: readonly string[]
  /**
   * 用户选的主题方向（1–3 个，已去重）；非空时主标签只从所选均匀抽，
   * 年龄带权重与分带排除项都不再生效（显式选择优先，spec §2）。
   */
  preferredTags?: readonly ThemeTagName[]
  /**
   * 主角类型（spec §3）：`human` 只抽人类子池、`animal` 只抽动物子池、
   * `any`（默认）抽 40 人并集。只过滤角色子池，不影响主标签/场景/物件，
   * 也不改变 RNG 消费顺序。
   */
  protagonistType?: ProtagonistType
  /** [0, 1)，测试注入确定性序列。 */
  rng: () => number
}

interface CandidateCluster {
  readonly name: MotifClusterName
  readonly candidates: readonly ThemeTagName[]
}

const THEME_TAG_NAMES: readonly ThemeTagName[] = THEME_TAGS.map((tag) => tag.name)

/**
 * 纯随机惊喜的五簇权重（spec §2 采样；`'8-10'` 不可新生成，仅作缺省等权）。
 * 权重为整数，一次 `rng()` 落在权重刻度上选簇，保证 RNG 消费顺序不变。
 */
const CLUSTER_WEIGHTS: Record<AgeBand, Record<MotifClusterName, number>> = {
  '6-7': { 顽童: 1, 爱: 1, 自然: 1, 自我: 1, 社群: 1 },
  '8-9': { 顽童: 30, 爱: 30, 自然: 20, 自我: 15, 社群: 5 },
  '10-12': { 顽童: 15, 爱: 25, 自然: 15, 自我: 25, 社群: 20 },
  '8-10': { 顽童: 1, 爱: 1, 自然: 1, 自我: 1, 社群: 1 },
}

/** 随机主标签池的分带排除项：8–9 不主动抽更难的「失去」「身份与归属」。 */
const BAND_EXCLUDED_TAGS: Record<AgeBand, readonly ThemeTagName[]> = {
  '6-7': [],
  '8-9': ['失去', '身份与归属'],
  '10-12': [],
  '8-10': [],
}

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
 * 按年龄带权重选主标签：一次 rng 选簇、一次 rng 选簇内标签。
 *
 * 剔除 `recentMainTags`（去重）与分带排除项后，被剔空的簇从候选集合中移除，
 * 剩余簇按原权重重新归一化；全部簇都空时回退到该带可抽池均匀
 * （8–9 为 23 个，其余 25 个）。角色/场景/物件不参与剔除。
 */
function pickMainTag(
  ageBand: AgeBand,
  recentMainTags: readonly string[],
  rng: () => number,
): ThemeTagName {
  const bandExcluded = new Set<string>(BAND_EXCLUDED_TAGS[ageBand])
  const excluded = new Set<string>([...recentMainTags, ...bandExcluded])
  const bandPool = THEME_TAG_NAMES.filter((tag) => !bandExcluded.has(tag))

  const candidateClusters: CandidateCluster[] = MOTIF_CLUSTERS.map((cluster): CandidateCluster => ({
    name: cluster.name,
    candidates: [...cluster.tags].filter((tag) => !excluded.has(tag)),
  })).filter((cluster) => cluster.candidates.length > 0)

  if (candidateClusters.length === 0) {
    return pick(bandPool, rng)
  }

  const weights = CLUSTER_WEIGHTS[ageBand]
  const total = candidateClusters.reduce((sum, cluster) => sum + weights[cluster.name], 0)
  const position = Math.min(Math.max(Math.floor(rng() * total), 0), total - 1)

  let accumulated = 0
  for (const cluster of candidateClusters) {
    accumulated += weights[cluster.name]
    if (position < accumulated) {
      return pick(cluster.candidates, rng)
    }
  }

  const last = candidateClusters[candidateClusters.length - 1] as CandidateCluster
  return pick(last.candidates, rng)
}

/**
 * 有主题方向时：主标签从所选均匀抽，一次 rng 即可（显式选择优先）。
 *
 * 先剔除最近 5 篇主标签；若所选全部被最近占用，回退到完整所选集合，
 * 不从其他标签抽。8–9 的分带排除项不作用于显式选择。
 */
function pickPreferredTag(
  preferredTags: readonly ThemeTagName[],
  recentMainTags: readonly string[],
  rng: () => number,
): ThemeTagName {
  const selected = [...new Set(preferredTags)]
  const recent = new Set(recentMainTags)
  const available = selected.filter((tag) => !recent.has(tag))
  return pick(available.length > 0 ? available : selected, rng)
}

/** 主角类型 → 角色候选池；`any` 为 40 人并集（spec §3）。 */
const CHARACTER_POOL_BY_TYPE: Record<ProtagonistType, readonly string[]> = {
  any: CHARACTER_POOL,
  human: HUMAN_CHARACTER_POOL,
  animal: ANIMAL_CHARACTER_POOL,
}

/**
 * spec §2：角色、场景、物件各均匀抽 1 个，不额外排除最近使用项。
 * 主角类型只决定角色的候选池；rng 按 Seed 字段顺序消费：
 * main_tag → character → scene → object。
 */
export function sampleSeed(input: SampleSeedInput): Seed {
  const { ageBand, recentMainTags, preferredTags, protagonistType, rng } = input
  const direction = preferredTags ?? []
  const characters = CHARACTER_POOL_BY_TYPE[protagonistType ?? 'any']

  return {
    main_tag:
      direction.length > 0
        ? pickPreferredTag(direction, recentMainTags, rng)
        : pickMainTag(ageBand, recentMainTags, rng),
    character: pick(characters, rng),
    scene: pick(SCENE_POOL, rng),
    object: pick(OBJECT_POOL, rng),
  }
}
