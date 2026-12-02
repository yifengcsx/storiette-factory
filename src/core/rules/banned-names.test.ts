import { describe, expect, it } from 'vitest'
import { BANNED_NAMES } from './banned-names'

/** spec §4.3 第 8 条列出的 20 个禁用专名，作为独立外部真值。 */
const SPEC_BANNED_NAMES = [
  '白雪公主',
  '灰姑娘',
  '小红帽',
  '睡美人',
  '青蛙王子',
  '丑小鸭',
  '卖火柴的小女孩',
  '皇帝的新装',
  '海的女儿',
  '阿拉丁',
  '阿里巴巴',
  '辛巴达',
  '孙悟空',
  '猪八戒',
  '唐僧',
  '哪吒',
  '神笔马良',
  '司马光',
  '孔融',
  '曹冲',
]

describe('禁用专名', () => {
  it('与 spec §4.3 第 8 条的 20 个名称和顺序一一对应', () => {
    expect([...BANNED_NAMES]).toEqual(SPEC_BANNED_NAMES)
  })

  it('数量锁定为 20 且不重复（票面 23 为笔误，以 spec 为准）', () => {
    expect(SPEC_BANNED_NAMES).toHaveLength(20)
    expect(new Set(SPEC_BANNED_NAMES).size).toBe(20)
    expect(BANNED_NAMES).toHaveLength(20)
    expect(new Set(BANNED_NAMES).size).toBe(20)
  })

  it('每个名称非空且不带书名号', () => {
    for (const name of BANNED_NAMES) {
      expect(name.trim(), name).toBe(name)
      expect(name.length, name).toBeGreaterThan(0)
      expect(name, name).not.toContain('《')
    }
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(BANNED_NAMES)).toBe(true)
  })
})
