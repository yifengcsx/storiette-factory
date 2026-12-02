import { describe, expect, it } from 'vitest'
import { MOTIF_CLUSTERS, TAG_DISAMBIGUATIONS, THEME_TAGS } from './tags'

/** spec §4.6 的 25 个标签与五母题簇，作为独立外部真值。 */
const SPEC_TAG_NAMES = [
  '勇气',
  '好奇心',
  '机智',
  '幽默与顽皮',
  '想象',
  '规则与自由',
  '亲情',
  '友谊',
  '善良',
  '感恩',
  '分享',
  '同理心',
  '离别与重逢',
  '自然与生命',
  '时间与耐心',
  '成长',
  '自我接纳',
  '诚实',
  '责任',
  '坚持',
  '失去',
  '怕与安全感',
  '公平',
  '合作',
  '身份与归属',
]

const SPEC_CLUSTERS: Array<{ name: string; tags: string[] }> = [
  {
    name: '顽童',
    tags: ['勇气', '好奇心', '机智', '幽默与顽皮', '想象', '规则与自由'],
  },
  {
    name: '爱',
    tags: ['亲情', '友谊', '善良', '感恩', '分享', '同理心', '离别与重逢'],
  },
  {
    name: '自然',
    tags: ['自然与生命', '时间与耐心', '成长'],
  },
  {
    name: '自我',
    tags: ['自我接纳', '诚实', '责任', '坚持', '失去', '怕与安全感'],
  },
  {
    name: '社群',
    tags: ['公平', '合作', '身份与归属'],
  },
]

describe('25 个主题标签', () => {
  it('与 spec §4.6 的名称和顺序一一对应', () => {
    expect(THEME_TAGS.map((tag) => tag.name)).toEqual(SPEC_TAG_NAMES)
  })

  it('每个标签都有非空的一句定义', () => {
    for (const tag of THEME_TAGS) {
      expect(tag.definition.trim().length, tag.name).toBeGreaterThan(0)
      expect(tag.definition.endsWith('。'), tag.name).toBe(true)
    }
  })

  it('标签名不重复', () => {
    expect(new Set(SPEC_TAG_NAMES).size).toBe(25)
    expect(new Set(THEME_TAGS.map((tag) => tag.name)).size).toBe(THEME_TAGS.length)
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(THEME_TAGS)).toBe(true)
    expect(THEME_TAGS.every((tag) => Object.isFrozen(tag))).toBe(true)
  })
})

describe('五母题簇', () => {
  it('恰好五簇，簇名与规模为顽童 6 / 爱 7 / 自然 3 / 自我 6 / 社群 3', () => {
    expect(MOTIF_CLUSTERS.map((cluster) => cluster.name)).toEqual([
      '顽童',
      '爱',
      '自然',
      '自我',
      '社群',
    ])
    expect(MOTIF_CLUSTERS.map((cluster) => cluster.tags.length)).toEqual([6, 7, 3, 6, 3])
  })

  it('每簇的标签与 spec §4.6 完全一致', () => {
    for (const expected of SPEC_CLUSTERS) {
      const cluster = MOTIF_CLUSTERS.find((candidate) => candidate.name === expected.name)
      expect(cluster, expected.name).toBeDefined()
      expect([...(cluster?.tags ?? [])], expected.name).toEqual(expected.tags)
    }
  })

  it('25 个标签全部归属且只归属一个簇', () => {
    const assigned = MOTIF_CLUSTERS.flatMap((cluster) => [...cluster.tags])
    expect(assigned).toHaveLength(25)
    expect(new Set(assigned).size).toBe(25)
    expect([...assigned].sort()).toEqual([...SPEC_TAG_NAMES].sort())
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(MOTIF_CLUSTERS)).toBe(true)
    expect(MOTIF_CLUSTERS.every((cluster) => Object.isFrozen(cluster.tags))).toBe(true)
  })
})

describe('三组近义消歧', () => {
  it('三组分别为勇气/坚持、友谊/合作、失去/离别与重逢', () => {
    expect(TAG_DISAMBIGUATIONS.map((group) => [...group.tags])).toEqual([
      ['勇气', '坚持'],
      ['友谊', '合作'],
      ['失去', '离别与重逢'],
    ])
  })

  it('消歧说明拼回去与 06 §2 原文逐字一致', () => {
    const sentence = TAG_DISAMBIGUATIONS.map((group) => group.distinction).join('；') + '。'
    expect(sentence).toBe(
      '勇气是面对恐惧仍向前，坚持是反复失败仍再来；友谊是关系与互相成全，合作是共同完成一件任务；失去是不可逆的消失，离别与重逢是距离中的牵挂、仍可再会。',
    )
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(TAG_DISAMBIGUATIONS)).toBe(true)
    expect(TAG_DISAMBIGUATIONS.every((group) => Object.isFrozen(group.tags))).toBe(true)
  })
})
