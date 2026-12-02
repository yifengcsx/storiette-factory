import { describe, expect, it } from 'vitest'
import { MOTIF_CLUSTERS, THEME_TAGS } from '../rules/tags'
import { CHARACTER_POOL, OBJECT_POOL, SCENE_POOL } from './pools'
import { sampleSeed } from './sample-seed'
import type { Seed } from './types'

function fixedRng(value: number): () => number {
  return () => value
}

function sampleManyRecent(): readonly string[] {
  return []
}

/** 确定性 LCG，替代 `Math.random`，让统计断言可复现。 */
function makeRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
}

function sampleMany(
  count: number,
  recentMainTags: readonly string[] = [],
  seed = 20261206,
): Seed[] {
  const rng = makeRng(seed)
  return Array.from({ length: count }, () => sampleSeed({ recentMainTags, rng }))
}

function clusterOf(tag: string): string {
  const cluster = MOTIF_CLUSTERS.find((candidate) =>
    (candidate.tags as readonly string[]).includes(tag),
  )
  if (!cluster) {
    throw new Error(`标签「${tag}」未归属任何母题簇`)
  }
  return cluster.name
}

function countByCluster(seeds: readonly Seed[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const seed of seeds) {
    const name = clusterOf(seed.main_tag)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

describe('种子结构与随机源契约', () => {
  it('rng 恒为 0 时取首个标签与各池首项', () => {
    expect(sampleSeed({ recentMainTags: sampleManyRecent(), rng: fixedRng(0) })).toStrictEqual({
      main_tag: '勇气',
      character: '小松鼠',
      scene: '春日森林',
      object: '围巾',
    })
  })

  it('rng 返回 1 时 clamp 到末项，不产生 undefined', () => {
    expect(sampleSeed({ recentMainTags: sampleManyRecent(), rng: fixedRng(1) })).toStrictEqual({
      main_tag: '身份与归属',
      character: '小女孩',
      scene: '山谷',
      object: '篮子',
    })
  })

  it('字段名恰为 main_tag/character/scene/object', () => {
    const seed = sampleSeed({ recentMainTags: sampleManyRecent(), rng: fixedRng(0.37) })

    expect(Object.keys(seed).sort()).toEqual(['character', 'main_tag', 'object', 'scene'])
  })

  it('主标签在 25 库，角色/场景/物件分别来自 24/16/16 池', () => {
    const tagNames = THEME_TAGS.map((tag) => tag.name)

    for (const value of [0, 0.12, 0.25, 0.5, 0.75, 0.999]) {
      const seed = sampleSeed({ recentMainTags: sampleManyRecent(), rng: fixedRng(value) })

      expect(tagNames, `rng=${value}`).toContain(seed.main_tag)
      expect(CHARACTER_POOL, `rng=${value}`).toContain(seed.character)
      expect(SCENE_POOL, `rng=${value}`).toContain(seed.scene)
      expect(OBJECT_POOL, `rng=${value}`).toContain(seed.object)
    }
  })

  it('不修改 recentMainTags 输入', () => {
    const recentMainTags = ['勇气', '勇气', '好奇心']
    const snapshot = [...recentMainTags]

    sampleSeed({ recentMainTags, rng: fixedRng(0.5) })

    expect(recentMainTags).toEqual(snapshot)
  })
})

describe('五簇等权', () => {
  it('每簇边际概率约 1/5，不按标签总数加权', () => {
    const counts = countByCluster(sampleMany(10_000))

    for (const cluster of MOTIF_CLUSTERS) {
      const count = counts.get(cluster.name) ?? 0
      expect(count, cluster.name).toBeGreaterThanOrEqual(1_800)
      expect(count, cluster.name).toBeLessThanOrEqual(2_200)
    }
  })
})

describe('簇内均匀', () => {
  it('固定簇内标签集合时，抽样覆盖该簇每个标签', () => {
    const love = MOTIF_CLUSTERS.find((cluster) => cluster.name === '爱')
    expect(love).toBeDefined()
    const loveTags = (love?.tags ?? []) as readonly string[]

    // 只留「爱」簇有候选：其余簇的标签全部剔除。
    const recentMainTags = THEME_TAGS.map((tag) => tag.name).filter(
      (name) => !loveTags.includes(name),
    )
    const seeds = sampleMany(2_000, recentMainTags)
    const seen = new Set(seeds.map((seed) => seed.main_tag))

    expect([...seen].sort()).toEqual([...loveTags].sort())
  })

  it('固定簇内标签集合时，各标签频次接近均匀', () => {
    const love = MOTIF_CLUSTERS.find((cluster) => cluster.name === '爱')
    const loveTags = (love?.tags ?? []) as readonly string[]
    const recentMainTags = THEME_TAGS.map((tag) => tag.name).filter(
      (name) => !loveTags.includes(name),
    )
    const seeds = sampleMany(2_000, recentMainTags)
    const counts = new Map<string, number>()
    for (const seed of seeds) {
      counts.set(seed.main_tag, (counts.get(seed.main_tag) ?? 0) + 1)
    }

    const expected = seeds.length / loveTags.length
    for (const tag of loveTags) {
      const count = counts.get(tag) ?? 0
      expect(count, tag).toBeGreaterThanOrEqual(expected * 0.7)
      expect(count, tag).toBeLessThanOrEqual(expected * 1.3)
    }
  })
})

describe('最近主标签剔除', () => {
  it('最近 5 篇的主标签去重后不再被抽中', () => {
    const recentMainTags = ['勇气', '勇气', '好奇心', '机智', '幽默与顽皮']
    const seeds = sampleMany(3_000, recentMainTags)
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    for (const excluded of ['勇气', '好奇心', '机智', '幽默与顽皮']) {
      expect(mainTags, excluded).not.toContain(excluded)
    }
    // 顽童簇仍有唯一候选，等权下仍会出现。
    expect(mainTags).toContain('规则与自由')
  })

  it('不足 5 篇时按实际条数剔除，未提到的标签仍会出现', () => {
    const seeds = sampleMany(2_000, ['勇气'])
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect(mainTags).not.toContain('勇气')
    expect(mainTags).toContain('好奇心')
  })
})

describe('空簇跳过', () => {
  it('某簇标签全部被剔除时跳过该簇，其余簇仍等权', () => {
    // 「自然」簇 3 个标签全被剔除；另两个标签只是普通剔除。
    const recentMainTags = ['自然与生命', '时间与耐心', '成长', '勇气', '好奇心']
    const seeds = sampleMany(4_000, recentMainTags)
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    for (const tag of ['自然与生命', '时间与耐心', '成长']) {
      expect(mainTags, tag).not.toContain(tag)
    }

    const counts = countByCluster(seeds)
    expect(counts.get('自然') ?? 0).toBe(0)
    for (const name of ['顽童', '爱', '自我', '社群']) {
      const count = counts.get(name) ?? 0
      expect(count, name).toBeGreaterThanOrEqual(800)
      expect(count, name).toBeLessThanOrEqual(1_200)
    }
  })
})

describe('全部簇空回退', () => {
  it('回退为全体 25 标签均匀，仍返回合法种子', () => {
    const allTags = THEME_TAGS.map((tag) => tag.name)
    const seeds = sampleMany(5_000, allTags)
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect([...mainTags].sort()).toEqual([...allTags].sort())

    // 回退应按 25 标签均匀，而不是五簇等权：簇占比回到标签数占比。
    const counts = countByCluster(seeds)
    for (const cluster of MOTIF_CLUSTERS) {
      const expected = (cluster.tags.length / allTags.length) * seeds.length
      const count = counts.get(cluster.name) ?? 0
      expect(count, cluster.name).toBeGreaterThan(expected * 0.85)
      expect(count, cluster.name).toBeLessThan(expected * 1.15)
    }
  })
})
