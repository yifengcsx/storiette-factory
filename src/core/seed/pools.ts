/**
 * v1.1 spec §3 的随机惊喜种子池：角色 40（24 动物＋16 人类）、场景 16、物件 16。
 *
 * 词表逐项取自 spec；池内容可按同等规模替换，但不得引入经典故事专名
 * 或不适龄内容。替换时同步 `pools.test.ts` 的规模与内容断言。
 *
 * 人类主角使用常见小名，不用经典故事专名/真实名人，也不存性别元数据：
 * 池是纯字符串数组，性格/能力由提示词统一约束，不按性别分配。
 */

/** 动物角色子池（24）：v1.0 的 22 个动物 + 小仓鼠、小浣熊。 */
export const ANIMAL_CHARACTER_POOL: readonly string[] = Object.freeze([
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
])

/** 人类主角子池（16）：男女均衡、含中性名，不含性别元数据。 */
export const HUMAN_CHARACTER_POOL: readonly string[] = Object.freeze([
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
])

/** 角色并集（40）；`protagonistType='any'` 从这里抽。 */
export const CHARACTER_POOL: readonly string[] = Object.freeze([
  ...ANIMAL_CHARACTER_POOL,
  ...HUMAN_CHARACTER_POOL,
])

/** 场景池（16）。 */
export const SCENE_POOL: readonly string[] = Object.freeze([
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
])

/** 物件池（16）。 */
export const OBJECT_POOL: readonly string[] = Object.freeze([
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
])
