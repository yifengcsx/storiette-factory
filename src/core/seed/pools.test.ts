import { describe, expect, it } from 'vitest'
import {
  ANIMAL_CHARACTER_POOL,
  CHARACTER_POOL,
  HUMAN_CHARACTER_POOL,
  OBJECT_POOL,
  SCENE_POOL,
} from './pools'

/**
 * v1.1 spec §3 的 24 个动物角色，独立抄写作为外部真值：
 * v1.0 的 22 个动物 + 新增「小仓鼠」「小浣熊」；「小男孩」「小女孩」移出动物池。
 */
const SPEC_ANIMAL_POOL = [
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
  '小仓鼠',
  '小浣熊',
]

/** v1.1 spec §3 的 16 个人类主角（男女均衡、含中性名，独立抄写）。 */
const SPEC_HUMAN_POOL = [
  '小满',
  '阿禾',
  '果果',
  '小北',
  '乐乐',
  '安安',
  '小舟',
  '小树',
  '米米',
  '朵朵',
  '小雨',
  '星星',
  '天天',
  '小川',
  '阿布',
  '圆圆',
]

/** spec §4.7 的 16 个场景（v1.1 不变）。 */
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

/** spec §4.7 的 16 个物件（v1.1 不变）。 */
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
 * 刻意独立抄写，不 import 14 号票的常量：独立副本才能作为更强的 oracle；
 * 两份字面量若漂移，14 的测试会另行暴露。人类主角名同样要过这一关。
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
  // 池内容可按同等规模替换，但规模锁定：换内容时同步本文件与 pools.ts。
  it('动物 24、人类 16、角色并集 40；场景 16、物件 16', () => {
    expect(ANIMAL_CHARACTER_POOL).toHaveLength(24)
    expect(HUMAN_CHARACTER_POOL).toHaveLength(16)
    expect(CHARACTER_POOL).toHaveLength(40)
    expect(SCENE_POOL).toHaveLength(16)
    expect(OBJECT_POOL).toHaveLength(16)
  })

  it('人类角色占角色池 40%', () => {
    expect(HUMAN_CHARACTER_POOL.length / CHARACTER_POOL.length).toBe(0.4)
  })

  it('每个池内无重复项', () => {
    expect(new Set(ANIMAL_CHARACTER_POOL).size).toBe(ANIMAL_CHARACTER_POOL.length)
    expect(new Set(HUMAN_CHARACTER_POOL).size).toBe(HUMAN_CHARACTER_POOL.length)
    expect(new Set(CHARACTER_POOL).size).toBe(CHARACTER_POOL.length)
    expect(new Set(SCENE_POOL).size).toBe(SCENE_POOL.length)
    expect(new Set(OBJECT_POOL).size).toBe(OBJECT_POOL.length)
  })

  it('角色并集恰为动物子池接人类子池，两子池互不重叠', () => {
    expect([...CHARACTER_POOL]).toEqual([...ANIMAL_CHARACTER_POOL, ...HUMAN_CHARACTER_POOL])

    const humans = new Set(HUMAN_CHARACTER_POOL)
    expect(ANIMAL_CHARACTER_POOL.filter((item) => humans.has(item))).toEqual([])
  })
})

describe('种子池内容', () => {
  it('动物子池与 spec §3 逐项一致', () => {
    expect([...ANIMAL_CHARACTER_POOL]).toEqual(SPEC_ANIMAL_POOL)
  })

  it('人类子池与 spec §3 逐项一致', () => {
    expect([...HUMAN_CHARACTER_POOL]).toEqual(SPEC_HUMAN_POOL)
  })

  it('角色并集与 spec §3 逐项一致', () => {
    expect([...CHARACTER_POOL]).toEqual([...SPEC_ANIMAL_POOL, ...SPEC_HUMAN_POOL])
  })

  it('场景池与 spec §4.7 逐项一致', () => {
    expect([...SCENE_POOL]).toEqual(SPEC_SCENE_POOL)
  })

  it('物件池与 spec §4.7 逐项一致', () => {
    expect([...OBJECT_POOL]).toEqual(SPEC_OBJECT_POOL)
  })

  it('v1.0 的「小男孩」「小女孩」已移出所有角色池', () => {
    for (const legacy of ['小男孩', '小女孩']) {
      expect(CHARACTER_POOL, legacy).not.toContain(legacy)
      expect(ANIMAL_CHARACTER_POOL, legacy).not.toContain(legacy)
      expect(HUMAN_CHARACTER_POOL, legacy).not.toContain(legacy)
    }
  })
})

describe('池内容不含经典故事专名', () => {
  it('oracle 恰为 spec §4.3 第 8 条的 20 个互不重复的专名', () => {
    expect(FORBIDDEN_PROPER_NAMES).toHaveLength(20)
    expect(new Set(FORBIDDEN_PROPER_NAMES).size).toBe(20)
    expect(FORBIDDEN_PROPER_NAMES).toContain('白雪公主')
    expect(FORBIDDEN_PROPER_NAMES).toContain('曹冲')
  })

  it('动物、人类、角色并集、场景、物件都命中不到任何禁用专名', () => {
    expect(findForbiddenProperNames(ANIMAL_CHARACTER_POOL)).toEqual([])
    expect(findForbiddenProperNames(HUMAN_CHARACTER_POOL)).toEqual([])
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

describe('人类主角不存性别元数据', () => {
  // 池是纯字符串数组：名字本身不带性别字段，也不按性别分配性格/能力。
  it('人类名不含「男」「女」等性别字眼', () => {
    const gendered = HUMAN_CHARACTER_POOL.filter((name) => /[男女]/u.test(name))

    expect(gendered).toEqual([])
  })

  it('人类名均为 2–3 个汉字，不含拉丁字母、数字或空白', () => {
    for (const name of HUMAN_CHARACTER_POOL) {
      expect(name, name).toMatch(/^[\u4e00-\u9fff]{2,3}$/u)
    }
  })
})
