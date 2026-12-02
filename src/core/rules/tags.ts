/**
 * 25 个主题标签的单一来源（06 §2【九、主题标签】、spec §4.6）。
 *
 * 系统提示词（`prompt/system-prompt.ts`）逐字取自 06 §2，不从本文件拼接；
 * 本文件服务种子采样（15）与硬校验（14）。两边一致性由
 * `prompt/system-prompt.test.ts` 的交叉断言锁定，防止双源漂移。
 */

export interface ThemeTagDefinition {
  readonly name: string
  readonly definition: string
}

export type MotifClusterName = '顽童' | '爱' | '自然' | '自我' | '社群'

export interface MotifCluster {
  readonly name: MotifClusterName
  readonly tags: readonly ThemeTagName[]
}

export interface TagDisambiguation {
  readonly tags: readonly [ThemeTagName, ThemeTagName]
  readonly distinction: string
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
    Object.freeze(value)
  }
  return value
}

export const THEME_TAGS = deepFreeze([
  { name: '勇气', definition: '明知害怕仍向前一步。' },
  { name: '好奇心', definition: '想知道"为什么"并动手验证。' },
  { name: '机智', definition: '用脑子而非力气解决问题。' },
  { name: '幽默与顽皮', definition: '用玩笑化解压力、试探边界。' },
  { name: '想象', definition: '用想象改造无聊或局促的现实。' },
  { name: '规则与自由', definition: '理解规则背后的原因。' },
  { name: '亲情', definition: '家人之间不必说出口的牵挂。' },
  { name: '友谊', definition: '非血缘的选择与互相成全。' },
  { name: '善良', definition: '不图回报的善意。' },
  { name: '感恩', definition: '记住并回应别人的好。' },
  { name: '分享', definition: '把有限的东西分出去。' },
  { name: '同理心', definition: '看见并回应别人的感受。' },
  { name: '离别与重逢', definition: '距离中的牵挂。' },
  { name: '自然与生命', definition: '万物的生长与循环。' },
  { name: '时间与耐心', definition: '等待的价值。' },
  { name: '成长', definition: '能力或认知向前一小步。' },
  { name: '自我接纳', definition: '接纳自己的"不一样"。' },
  { name: '诚实', definition: '说真话并承担后果。' },
  { name: '责任', definition: '答应的事要做到。' },
  { name: '坚持', definition: '反复失败后仍再来一次。' },
  { name: '失去', definition: '接受不可逆的离开。' },
  { name: '怕与安全感', definition: '害怕时找到安放自己的地方。' },
  { name: '公平', definition: '分配与对待的公道。' },
  { name: '合作', definition: '一个人做不到，一起可以。' },
  { name: '身份与归属', definition: '我是谁、我属于哪里。' },
] as const)

export type ThemeTagName = (typeof THEME_TAGS)[number]['name']

export const MOTIF_CLUSTERS = deepFreeze([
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
] as const satisfies readonly MotifCluster[])

export const TAG_DISAMBIGUATIONS = deepFreeze([
  {
    tags: ['勇气', '坚持'],
    distinction: '勇气是面对恐惧仍向前，坚持是反复失败仍再来',
  },
  {
    tags: ['友谊', '合作'],
    distinction: '友谊是关系与互相成全，合作是共同完成一件任务',
  },
  {
    tags: ['失去', '离别与重逢'],
    distinction: '失去是不可逆的消失，离别与重逢是距离中的牵挂、仍可再会',
  },
] as const satisfies readonly TagDisambiguation[])
