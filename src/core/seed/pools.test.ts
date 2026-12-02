import { describe, expect, it } from 'vitest'
import { CHARACTER_POOL, OBJECT_POOL, SCENE_POOL } from './pools'

/** spec §4.7 的 24 个角色，独立抄写作为外部真值。 */
const SPEC_CHARACTER_POOL = [
  '小松鼠',
  '小兔子',
  '小熊',
  '小狐狸',
  '小刺猬',
  '小乌龟',
  '小象',
  '小猴子',
  '小鸭子',
  '小青蛙',
  '小猫',
  '小狗',
  '小蚂蚁',
  '小蜜蜂',
  '小蜗牛',
  '小鹿',
  '小老虎',
  '小企鹅',
  '小海豚',
  '小鲸鱼',
  '小羊',
  '小马',
  '小男孩',
  '小女孩',
]

/** spec §4.7 的 16 个场景。 */
const SPEC_SCENE_POOL = [
  '春日森林',
  '夏日河边',
  '秋日果园',
  '冬日雪地',
  '海边沙滩',
  '山顶草地',
  '夜晚院子',
  '雨中屋檐',
  '小镇集市',
  '老式图书馆',
  '学校操场',
  '家门口小巷',
  '阁楼',
  '厨房',
  '菜园',
  '山谷',
]

/** spec §4.7 的 16 个物件。 */
const SPEC_OBJECT_POOL = [
  '围巾',
  '风筝',
  '灯笼',
  '雨伞',
  '小石头',
  '纽扣',
  '种子',
  '风铃',
  '纸船',
  '手电筒',
  '饭盒',
  '水壶',
  '画笔',
  '口琴',
  '梯子',
  '篮子',
]

/**
 * spec §4.3 第 8 条的 20 个禁用专名。
 *
 * 刻意独立抄写，不 import 14 号票的常量：14 正并行开发，独立副本才能作为
 * 更强的 oracle；两份字面量若漂移，14 的测试会另行暴露。
 */
const FORBIDDEN_PROPER_NAMES = [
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

/** 返回池中命中禁用专名的条目，形如「小松鼠 含 白雪公主」。 */
function findForbiddenProperNames(pool: readonly string[]): string[] {
  return pool.flatMap((item) =>
    FORBIDDEN_PROPER_NAMES.filter((name) => item.includes(name)).map(
      (name) => `${item} 含 ${name}`,
    ),
  )
}

describe('种子池规模', () => {
  it('角色 24、场景 16、物件 16', () => {
    expect(CHARACTER_POOL).toHaveLength(24)
    expect(SCENE_POOL).toHaveLength(16)
    expect(OBJECT_POOL).toHaveLength(16)
  })

  it('每个池内无重复项', () => {
    expect(new Set(CHARACTER_POOL).size).toBe(CHARACTER_POOL.length)
    expect(new Set(SCENE_POOL).size).toBe(SCENE_POOL.length)
    expect(new Set(OBJECT_POOL).size).toBe(OBJECT_POOL.length)
  })
})

describe('种子池内容', () => {
  it('角色池与 spec §4.7 逐项一致', () => {
    expect([...CHARACTER_POOL]).toEqual(SPEC_CHARACTER_POOL)
  })

  it('场景池与 spec §4.7 逐项一致', () => {
    expect([...SCENE_POOL]).toEqual(SPEC_SCENE_POOL)
  })

  it('物件池与 spec §4.7 逐项一致', () => {
    expect([...OBJECT_POOL]).toEqual(SPEC_OBJECT_POOL)
  })
})

describe('池内容不含经典故事专名', () => {
  it('oracle 恰为 spec §4.3 第 8 条的 20 个互不重复的专名', () => {
    expect(FORBIDDEN_PROPER_NAMES).toHaveLength(20)
    expect(new Set(FORBIDDEN_PROPER_NAMES).size).toBe(20)
    expect(FORBIDDEN_PROPER_NAMES).toContain('白雪公主')
    expect(FORBIDDEN_PROPER_NAMES).toContain('曹冲')
  })

  it('角色池、场景池、物件池都命中不到任何禁用专名', () => {
    expect(findForbiddenProperNames(CHARACTER_POOL)).toEqual([])
    expect(findForbiddenProperNames(SCENE_POOL)).toEqual([])
    expect(findForbiddenProperNames(OBJECT_POOL)).toEqual([])
  })

  it('阳性对照：把专名注入池副本后，同一断言能抓到', () => {
    const tainted = [
      [...CHARACTER_POOL, '白雪公主'],
      [...SCENE_POOL, '灰姑娘的舞会'],
      [...OBJECT_POOL, '孙悟空的金箍棒'],
    ]

    expect(findForbiddenProperNames(tainted[0]!)).toEqual(['白雪公主 含 白雪公主'])
    expect(findForbiddenProperNames(tainted[1]!)).toEqual(['灰姑娘的舞会 含 灰姑娘'])
    expect(findForbiddenProperNames(tainted[2]!)).toEqual(['孙悟空的金箍棒 含 孙悟空'])
  })
})
