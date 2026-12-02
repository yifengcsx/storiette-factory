import { describe, expect, it } from 'vitest'
import { formatLocalDate, formatLocalDateFromIso } from './dates'

describe('formatLocalDate', () => {
  it('按本机时区补零输出 YYYY-MM-DD', () => {
    expect(formatLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(formatLocalDate(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31')
    expect(formatLocalDate(new Date(2026, 6, 9, 12, 0))).toBe('2026-07-09')
  })

  it('取本地年月日而不是 UTC 日期', () => {
    // 本地 2026-01-01 00:30；在 UTC+8 其 UTC 日期是 2025-12-31。
    expect(formatLocalDate(new Date(2026, 0, 1, 0, 30))).toBe('2026-01-01')
  })
})

describe('formatLocalDateFromIso', () => {
  it('把 ISO UTC 持久化时间格式化为本地日期', () => {
    const localNoon = new Date(2026, 2, 8, 12, 0)
    expect(formatLocalDateFromIso(localNoon.toISOString())).toBe('2026-03-08')
  })

  it('非法时间输入抛 RangeError', () => {
    expect(() => formatLocalDateFromIso('not-a-date')).toThrow(RangeError)
  })
})
