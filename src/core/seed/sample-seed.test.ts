import { describe, expect, it } from 'vitest'
import type { AgeBand, ProtagonistType } from '../contracts/types'
import { MOTIF_CLUSTERS, THEME_TAGS, type ThemeTagName } from '../rules/tags'
import {
  ANIMAL_CHARACTER_POOL,
  CHARACTER_POOL,
  HUMAN_CHARACTER_POOL,
  OBJECT_POOL,
  SCENE_POOL,
} from './pools'
import { sampleSeed } from './sample-seed'
import type { Seed } from './types'

function fixedRng(value: number): () => number {
  return () => value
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
  options: {
    ageBand?: AgeBand
    recentMainTags?: readonly string[]
    preferredTags?: readonly ThemeTagName[]
    protagonistType?: ProtagonistType
    seed?: number
  } = {},
): Seed[] {
  const rng = makeRng(options.seed ?? 20261206)
  return Array.from({ length: count }, () =>
    sampleSeed({
      ageBand: options.ageBand ?? '6-7',
      recentMainTags: options.recentMainTags ?? [],
      ...(options.preferredTags === undefined ? {} : { preferredTags: options.preferredTags }),
      ...(options.protagonistType === undefined
        ? {}
        : { protagonistType: options.protagonistType }),
      rng,
    }),
  )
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

function clusterTags(name: string): readonly string[] {
  const cluster = MOTIF_CLUSTERS.find((candidate) => candidate.name === name)
  if (!cluster) {
    throw new Error(`母题簇「${name}」不存在`)
  }
  return cluster.tags as readonly string[]
}

function countByCluster(seeds: readonly Seed[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const seed of seeds) {
    const name = clusterOf(seed.main_tag)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

function expectShare(
  counts: Map<string, number>,
  total: number,
  shares: ReadonlyArray<readonly [string, number]>,
  relativeTolerance = 0.15,
): void {
  for (const [cluster, expectedShare] of shares) {
    const expected = total * expectedShare
    const count = counts.get(cluster) ?? 0
    expect(count, cluster).toBeGreaterThanOrEqual(Math.floor(expected * (1 - relativeTolerance)))
    expect(count, cluster).toBeLessThanOrEqual(Math.ceil(expected * (1 + relativeTolerance)))
  }
}

describe('种子结构与随机源契约', () => {
  it('rng 恒为 0 时取首个标签与各池首项', () => {
    expect(sampleSeed({ ageBand: '6-7', recentMainTags: [], rng: fixedRng(0) })).toStrictEqual({
      main_tag: '勇气',
      character: '小松鼠',
      scene: '春日森林',
      object: '围巾',
    })
  })

  it('rng 返回 1 时 clamp 到末项，不产生 undefined', () => {
    expect(sampleSeed({ ageBand: '6-7', recentMainTags: [], rng: fixedRng(1) })).toStrictEqual({
      main_tag: '身份与归属',
      character: '圆圆',
      scene: '山谷',
      object: '篮子',
    })
  })

  it('字段名恰为 main_tag/character/scene/object', () => {
    const seed = sampleSeed({ ageBand: '6-7', recentMainTags: [], rng: fixedRng(0.37) })

    expect(Object.keys(seed).sort()).toEqual(['character', 'main_tag', 'object', 'scene'])
  })

  it('主标签在 25 库，角色/场景/物件分别来自 40/16/16 池', () => {
    const tagNames = THEME_TAGS.map((tag) => tag.name)

    for (const value of [0, 0.12, 0.25, 0.5, 0.75, 0.999]) {
      const seed = sampleSeed({ ageBand: '6-7', recentMainTags: [], rng: fixedRng(value) })

      expect(tagNames, `rng=${value}`).toContain(seed.main_tag)
      expect(CHARACTER_POOL, `rng=${value}`).toContain(seed.character)
      expect(SCENE_POOL, `rng=${value}`).toContain(seed.scene)
      expect(OBJECT_POOL, `rng=${value}`).toContain(seed.object)
    }
  })

  it('不修改 recentMainTags 输入', () => {
    const recentMainTags = ['勇气', '勇气', '好奇心']
    const snapshot = [...recentMainTags]

    sampleSeed({ ageBand: '6-7', recentMainTags, rng: fixedRng(0.5) })

    expect(recentMainTags).toEqual(snapshot)
  })
})

describe('6–7 五簇等权（分布不变）', () => {
  it('每簇边际概率约 1/5，不按标签总数加权', () => {
    const counts = countByCluster(sampleMany(10_000, { ageBand: '6-7' }))

    for (const cluster of MOTIF_CLUSTERS) {
      const count = counts.get(cluster.name) ?? 0
      expect(count, cluster.name).toBeGreaterThanOrEqual(1_800)
      expect(count, cluster.name).toBeLessThanOrEqual(2_200)
    }
  })
})

describe('8–9 分带权重与排除', () => {
  it('顽童 30 / 爱 30 / 自然 20 / 自我 15 / 社群 5', () => {
    const total = 10_000
    const counts = countByCluster(sampleMany(total, { ageBand: '8-9' }))

    expectShare(counts, total, [
      ['顽童', 0.3],
      ['爱', 0.3],
      ['自然', 0.2],
      ['自我', 0.15],
      ['社群', 0.05],
    ])
  })

  it('随机主标签池排除「失去」与「身份与归属」', () => {
    const mainTags = new Set(sampleMany(5_000, { ageBand: '8-9' }).map((seed) => seed.main_tag))

    expect(mainTags).not.toContain('失去')
    expect(mainTags).not.toContain('身份与归属')
    expect(mainTags.size).toBe(23)
  })
})

describe('10–12 分带权重', () => {
  it('顽童 15 / 爱 25 / 自然 15 / 自我 25 / 社群 20', () => {
    const total = 10_000
    const counts = countByCluster(sampleMany(total, { ageBand: '10-12' }))

    expectShare(counts, total, [
      ['顽童', 0.15],
      ['爱', 0.25],
      ['自然', 0.15],
      ['自我', 0.25],
      ['社群', 0.2],
    ])
  })

  it('25 个标签全部可用', () => {
    const mainTags = new Set(sampleMany(5_000, { ageBand: '10-12' }).map((seed) => seed.main_tag))

    expect([...mainTags].sort()).toEqual(THEME_TAGS.map((tag) => tag.name).sort())
  })
})

describe('簇内均匀', () => {
  it('固定簇内标签集合时，抽样覆盖该簇每个标签', () => {
    const loveTags = clusterTags('爱')

    // 只留「爱」簇有候选：其余簇的标签全部剔除。
    const recentMainTags = THEME_TAGS.map((tag) => tag.name).filter(
      (name) => !loveTags.includes(name),
    )
    const seeds = sampleMany(2_000, { ageBand: '6-7', recentMainTags })
    const seen = new Set(seeds.map((seed) => seed.main_tag))

    expect([...seen].sort()).toEqual([...loveTags].sort())
  })

  it('固定簇内标签集合时，各标签频次接近均匀', () => {
    const loveTags = clusterTags('爱')
    const recentMainTags = THEME_TAGS.map((tag) => tag.name).filter(
      (name) => !loveTags.includes(name),
    )
    const seeds = sampleMany(2_000, { ageBand: '6-7', recentMainTags })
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
    const seeds = sampleMany(3_000, { ageBand: '6-7', recentMainTags })
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    for (const excluded of ['勇气', '好奇心', '机智', '幽默与顽皮']) {
      expect(mainTags, excluded).not.toContain(excluded)
    }
    // 顽童簇仍有唯一候选，等权下仍会出现。
    expect(mainTags).toContain('规则与自由')
  })

  it('不足 5 篇时按实际条数剔除，未提到的标签仍会出现', () => {
    const seeds = sampleMany(2_000, { ageBand: '6-7', recentMainTags: ['勇气'] })
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect(mainTags).not.toContain('勇气')
    expect(mainTags).toContain('好奇心')
  })
})

describe('空簇跳过与重新归一化', () => {
  it('某簇标签全部被剔除时跳过该簇，其余簇仍等权', () => {
    const recentMainTags = ['自然与生命', '时间与耐心', '成长', '勇气', '好奇心']
    const seeds = sampleMany(4_000, { ageBand: '6-7', recentMainTags })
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

  it('8–9 某簇剔空后按剩余簇权重重新归一化', () => {
    const recentMainTags = clusterTags('顽童')
    const total = 4_000
    const counts = countByCluster(sampleMany(total, { ageBand: '8-9', recentMainTags }))

    expect(counts.get('顽童') ?? 0).toBe(0)
    // 剩余权重 30/20/15/5，总和 70。
    expectShare(counts, total, [
      ['爱', 30 / 70],
      ['自然', 20 / 70],
      ['自我', 15 / 70],
      ['社群', 5 / 70],
    ])
  })
})

describe('全部簇空回退该带可抽池', () => {
  const allTags = THEME_TAGS.map((tag) => tag.name)

  it('8–9 回退为 23 个可抽标签均匀', () => {
    const seeds = sampleMany(5_000, { ageBand: '8-9', recentMainTags: allTags })
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect([...mainTags].sort()).toEqual(
      allTags.filter((tag) => tag !== '失去' && tag !== '身份与归属').sort(),
    )

    // 回退按 23 标签均匀，而不是五簇加权：簇占比回到标签数占比。
    const counts = countByCluster(seeds)
    expectShare(
      counts,
      seeds.length,
      MOTIF_CLUSTERS.map((cluster) => {
        const excluded = cluster.name === '自我' ? 1 : cluster.name === '社群' ? 1 : 0
        return [cluster.name, (cluster.tags.length - excluded) / 23] as const
      }),
    )
  })

  it('10–12 回退为全体 25 标签均匀', () => {
    const seeds = sampleMany(5_000, { ageBand: '10-12', recentMainTags: allTags })
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect([...mainTags].sort()).toEqual([...allTags].sort())

    const counts = countByCluster(seeds)
    for (const cluster of MOTIF_CLUSTERS) {
      const expected = (cluster.tags.length / allTags.length) * seeds.length
      const count = counts.get(cluster.name) ?? 0
      expect(count, cluster.name).toBeGreaterThan(expected * 0.85)
      expect(count, cluster.name).toBeLessThan(expected * 1.15)
    }
  })
})

describe('主题方向优先（preferredTags）', () => {
  it('有方向时主标签只从所选均匀抽，覆盖分带排除项（显式选择优先）', () => {
    const seeds = sampleMany(4_000, {
      ageBand: '8-9',
      preferredTags: ['失去', '身份与归属'],
    })
    const counts = new Map<string, number>()
    for (const seed of seeds) {
      counts.set(seed.main_tag, (counts.get(seed.main_tag) ?? 0) + 1)
    }

    expect([...counts.keys()].sort()).toEqual(['失去', '身份与归属'].sort())
    for (const tag of ['失去', '身份与归属']) {
      const count = counts.get(tag) ?? 0
      expect(count, tag).toBeGreaterThanOrEqual(seeds.length * 0.42)
      expect(count, tag).toBeLessThanOrEqual(seeds.length * 0.58)
    }
  })

  it('方向优先于年龄带权重：8–9 选社群权重最低的标签也只会命中它', () => {
    const seeds = sampleMany(1_000, { ageBand: '8-9', preferredTags: ['公平'] })

    expect(new Set(seeds.map((seed) => seed.main_tag))).toEqual(new Set(['公平']))
  })

  it('先剔除最近 5 篇主标签，剩余所选仍均匀', () => {
    const seeds = sampleMany(2_000, {
      ageBand: '6-7',
      preferredTags: ['勇气', '好奇心', '机智'],
      recentMainTags: ['勇气', '好奇心'],
    })
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect([...mainTags]).toEqual(['机智'])
  })

  it('所选全部被最近占用时回退到完整所选，不从其他标签抽', () => {
    const seeds = sampleMany(2_000, {
      ageBand: '6-7',
      preferredTags: ['勇气', '好奇心'],
      recentMainTags: ['勇气', '好奇心', '机智'],
    })
    const mainTags = new Set(seeds.map((seed) => seed.main_tag))

    expect([...mainTags].sort()).toEqual(['勇气', '好奇心'].sort())
  })

  it('空数组视为无方向：与省略 preferredTags 的抽样结果一致', () => {
    const values = [0.21, 0.5, 0.5, 0.5]
    const rngOf = (): (() => number) => {
      let index = 0
      return () => values[index++] ?? 0
    }

    const withEmpty = sampleSeed({
      ageBand: '8-9',
      recentMainTags: [],
      preferredTags: [],
      rng: rngOf(),
    })
    const without = sampleSeed({ ageBand: '8-9', recentMainTags: [], rng: rngOf() })

    expect(withEmpty).toStrictEqual(without)
  })

  it('RNG 消费顺序仍为 main_tag → character → scene → object', () => {
    const values = [0.99, 0, 0, 0]
    let index = 0
    const rng = (): number => values[index++] ?? 0

    expect(
      sampleSeed({ ageBand: '6-7', recentMainTags: [], preferredTags: ['勇气', '好奇心'], rng }),
    ).toStrictEqual({
      main_tag: '好奇心',
      character: '小松鼠',
      scene: '春日森林',
      object: '围巾',
    })
  })
})

describe('RNG 消费顺序', () => {
  it('main_tag → character → scene → object：固定序列两次采样连续可复现', () => {
    const values = [0.99, 0.99, 0.99, 0.99, 0.99, 0, 0, 0, 0, 0]
    let index = 0
    const rng = (): number => values[index++] ?? 0

    const first = sampleSeed({ ageBand: '10-12', recentMainTags: [], rng })
    const second = sampleSeed({ ageBand: '10-12', recentMainTags: [], rng })

    expect(first).toStrictEqual({
      main_tag: '身份与归属',
      character: '圆圆',
      scene: '山谷',
      object: '篮子',
    })
    expect(second).toStrictEqual({
      main_tag: '勇气',
      character: '小松鼠',
      scene: '春日森林',
      object: '围巾',
    })
  })

  it('8–9 的 rng=0.99 落在社群簇且末尾标签跳过排除项', () => {
    expect(sampleSeed({ ageBand: '8-9', recentMainTags: [], rng: fixedRng(0.99) }).main_tag).toBe(
      '合作',
    )
  })

  it('10–12 的 rng=0.99 落在社群簇末尾标签', () => {
    expect(sampleSeed({ ageBand: '10-12', recentMainTags: [], rng: fixedRng(0.99) }).main_tag).toBe(
      '身份与归属',
    )
  })
})

/** 按给定序列逐次返回的 rng，用来锁定「同 RNG 下不同主角类型」的字段。 */
function sequenceRng(values: readonly number[]): () => number {
  let index = 0
  return () => values[index++] ?? 0
}

describe('主角类型过滤（spec §3）', () => {
  it('human 只从人类子池抽，覆盖全部 16 名', () => {
    const seeds = sampleMany(4_000, { ageBand: '6-7', protagonistType: 'human' })
    const characters = new Set(seeds.map((seed) => seed.character))

    expect([...characters].sort()).toEqual([...HUMAN_CHARACTER_POOL].sort())
    for (const seed of seeds) {
      expect(HUMAN_CHARACTER_POOL, seed.character).toContain(seed.character)
    }
  })

  it('animal 只从动物子池抽，覆盖全部 24 名', () => {
    const seeds = sampleMany(4_000, { ageBand: '6-7', protagonistType: 'animal' })
    const characters = new Set(seeds.map((seed) => seed.character))

    expect([...characters].sort()).toEqual([...ANIMAL_CHARACTER_POOL].sort())
    for (const seed of seeds) {
      expect(ANIMAL_CHARACTER_POOL, seed.character).toContain(seed.character)
    }
  })

  it('any 从 40 人并集抽，动物与人类都会出现', () => {
    const seeds = sampleMany(4_000, { ageBand: '6-7', protagonistType: 'any' })
    const characters = new Set(seeds.map((seed) => seed.character))

    expect([...characters].sort()).toEqual([...CHARACTER_POOL].sort())
    expect(HUMAN_CHARACTER_POOL.some((name) => characters.has(name))).toBe(true)
    expect(ANIMAL_CHARACTER_POOL.some((name) => characters.has(name))).toBe(true)
  })

  it('默认 any：省略 protagonistType 与显式 any 结果一致', () => {
    const values = [0.42, 0.66, 0.5, 0.5, 0.5]
    const omitted = sampleSeed({
      ageBand: '8-9',
      recentMainTags: [],
      rng: sequenceRng(values),
    })
    const explicit = sampleSeed({
      ageBand: '8-9',
      recentMainTags: [],
      protagonistType: 'any',
      rng: sequenceRng(values),
    })

    expect(omitted).toStrictEqual(explicit)
  })

  it('与主题方向、年龄带、最近剔除独立：同 RNG 下只有角色随类型变化', () => {
    // 8–9 + 显式方向：主标签 2 次 rng，角色/场景/物件各 1 次。
    const values = [0.9, 0.5, 0.5, 0.5, 0.5]
    const base = {
      ageBand: '8-9' as const,
      recentMainTags: ['机智'],
      preferredTags: ['勇气', '好奇心'] as const,
    }

    const any = sampleSeed({
      ...base,
      preferredTags: [...base.preferredTags],
      rng: sequenceRng(values),
    })
    const human = sampleSeed({
      ...base,
      preferredTags: [...base.preferredTags],
      protagonistType: 'human',
      rng: sequenceRng(values),
    })
    const animal = sampleSeed({
      ...base,
      preferredTags: [...base.preferredTags],
      protagonistType: 'animal',
      rng: sequenceRng(values),
    })

    for (const seed of [any, human, animal]) {
      expect(seed.main_tag).toBe(any.main_tag)
      expect(seed.scene).toBe(any.scene)
      expect(seed.object).toBe(any.object)
    }
    expect(['勇气', '好奇心']).toContain(any.main_tag)
    expect(HUMAN_CHARACTER_POOL).toContain(human.character)
    expect(ANIMAL_CHARACTER_POOL).toContain(animal.character)
    expect(new Set([any.character, human.character, animal.character]).size).toBe(3)
  })

  it('human 不改变 6–7 的五簇等权分布', () => {
    const counts = countByCluster(sampleMany(10_000, { ageBand: '6-7', protagonistType: 'human' }))

    for (const cluster of MOTIF_CLUSTERS) {
      const count = counts.get(cluster.name) ?? 0
      expect(count, cluster.name).toBeGreaterThanOrEqual(1_800)
      expect(count, cluster.name).toBeLessThanOrEqual(2_200)
    }
  })

  it('RNG 消费顺序不因类型变化：main_tag → character → scene → object', () => {
    const values = [0.99, 0.99, 0.99, 0.99, 0.99]

    expect(
      sampleSeed({
        ageBand: '6-7',
        recentMainTags: [],
        protagonistType: 'human',
        rng: sequenceRng(values),
      }),
    ).toStrictEqual({
      main_tag: '身份与归属',
      character: '圆圆',
      scene: '山谷',
      object: '篮子',
    })
  })
})
