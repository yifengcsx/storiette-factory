/**
 * 本地日期显示：持久化时间一律是 ISO 8601 UTC，界面与文件名按本机时区取
 * 年/月/日并补零。这里刻意不用 `Intl` 的 locale 输出，避免不同 ICU 版本
 * 产生非 `YYYY-MM-DD` 的形状（DT12）。
 */
export function formatLocalDate(date: Date): string {
  const time = date.getTime()
  if (Number.isNaN(time)) {
    throw new RangeError('无效的日期')
  }

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatLocalDateFromIso(isoTimestamp: string): string {
  return formatLocalDate(new Date(isoTimestamp))
}
