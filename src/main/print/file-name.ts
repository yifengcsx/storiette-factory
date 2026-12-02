/**
 * 导出 PDF 的默认文件名（spec §7.6 / §8.2）。
 *
 * 保存框由 26 号票在 `print:run` 里弹；这里只提供可复用的纯函数：
 * 非法字符 `\/:*?"<>|` → `_`，空标题回退「未命名」。
 * 渲染层的建议名（`renderer/src/print/file-name.ts`）遵守同一规则。
 */

const ILLEGAL_FILENAME_CHARS = /[\\/:*?"<>|]/g

const FALLBACK_TITLE = '未命名'

export function sanitizeFileNameTitle(title: string): string {
  const trimmed = title.trim()
  if (trimmed === '') {
    return FALLBACK_TITLE
  }
  return trimmed.replace(ILLEGAL_FILENAME_CHARS, '_')
}

export function defaultPdfFileName(title: string): string {
  return `小故事工坊-${sanitizeFileNameTitle(title)}.pdf`
}
