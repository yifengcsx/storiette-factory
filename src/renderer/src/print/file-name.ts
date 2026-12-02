/**
 * 导出 PDF 的默认文件名（渲染层建议值，spec §7.6）。
 *
 * 规则与主进程 `src/main/print/file-name.ts` 保持一致：非法字符
 * `\/:*?"<>|` 替换为 `_`；空标题回退「未命名」。主进程保存框前会再清洗一次，
 * 这里清洗是为了让保存框拿到可用的初始名。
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

export function suggestedPdfFileName(title: string): string {
  return `小故事工坊-${sanitizeFileNameTitle(title)}.pdf`
}
