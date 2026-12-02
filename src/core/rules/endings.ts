/**
 * 八种结局形态（06 §2【五、结尾与回味点】、spec §4.6）。
 *
 * 顺序即 06 原文列举顺序；提示词中的同名枚举由一致性测试锁定。
 */
export const ENDING_FORMS = Object.freeze([
  '反转式',
  '定格式',
  '留白式',
  '回归式',
  '换位式',
  '物件式',
  '转化式',
  '提问式',
] as const)

export type EndingForm = (typeof ENDING_FORMS)[number]
