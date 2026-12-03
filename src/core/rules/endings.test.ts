import { describe, expect, it } from 'vitest'
import { ENDING_FORMS } from './endings'

/** spec §4.2 / §4.6 的八种结局形态，作为独立外部真值。 */
const SPEC_ENDING_FORMS = [
  '反转式',
  '定格式',
  '留白式',
  '回归式',
  '换位式',
  '物件式',
  '转化式',
  '提问式',
]

describe('八种结局形态', () => {
  it('与 spec §4.6 的名称和顺序一一对应', () => {
    expect([...ENDING_FORMS]).toEqual(SPEC_ENDING_FORMS)
  })

  it('数量锁定为 8 且不重复', () => {
    expect(ENDING_FORMS).toHaveLength(8)
    expect(new Set(ENDING_FORMS).size).toBe(8)
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(ENDING_FORMS)).toBe(true)
  })
})
