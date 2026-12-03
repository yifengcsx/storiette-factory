import type { AgeBand, PrintMeta } from '@core/contracts'
import { formatLocalDateFromIso } from '@core/contracts/dates'

const AGE_BAND_LABELS: Record<AgeBand, string> = {
  '6-7': '6–7 岁',
  '8-9': '8–9 岁',
  '10-12': '10–12 岁',
  '8-10': '8–10 岁',
}

/** 首页题头元信息：年龄带 · 标签 · 字数 · 生成于 YYYY-MM-DD（本地时区）。 */
export function formatPrintMeta(meta: PrintMeta): string {
  const parts = [
    AGE_BAND_LABELS[meta.ageBand],
    ...(meta.tags.length > 0 ? [meta.tags.join(' / ')] : []),
    `约 ${meta.wordCount} 字`,
    `生成于 ${formatLocalDateFromIso(meta.createdAt)}`,
  ]
  return parts.join(' · ')
}
