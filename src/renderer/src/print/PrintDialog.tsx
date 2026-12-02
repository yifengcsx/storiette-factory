import { useState } from 'react'
import type { PrintDocument, PrintMode } from '@core/contracts'
import { suggestedPdfFileName } from './file-name'
import type { PrintOutcome } from './print-flow'
import { usePrint } from './usePrint'

/**
 * 打印弹层（spec §7.6）：入口在阅读器工具栏与创作台成品预览（31 号票接线）。
 * 只有「保留拼音」开关 +「系统打印」/「导出 PDF」两个动作；取消（关闭）
 * 不触发打印；进行中禁用全部控件。默认拼音跟随传入的 `reader.pinyinVisible`，
 * 不新增持久化键、不写故事库、不改设置。
 */

export interface PrintDialogViewProps {
  includePinyin: boolean
  busy: boolean
  onTogglePinyin(next: boolean): void
  onSystemPrint(): void
  onExportPdf(): void
  onClose(): void
}

export function PrintDialogView({
  includePinyin,
  busy,
  onTogglePinyin,
  onSystemPrint,
  onExportPdf,
  onClose,
}: PrintDialogViewProps): React.JSX.Element {
  return (
    <div className="print-dialog-backdrop">
      <div
        className="print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-dialog-title"
        data-include-pinyin={includePinyin ? 'true' : 'false'}
      >
        <button
          type="button"
          className="print-dialog-close"
          aria-label="关闭"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
        <h2 id="print-dialog-title">打印</h2>
        <label className="print-dialog-pinyin">
          <input
            type="checkbox"
            checked={includePinyin}
            disabled={busy}
            onChange={(event) => onTogglePinyin(event.currentTarget.checked)}
          />
          保留拼音
        </label>
        <div className="print-dialog-actions">
          <button type="button" disabled={busy} onClick={onSystemPrint}>
            系统打印
          </button>
          <button type="button" disabled={busy} onClick={onExportPdf}>
            导出 PDF
          </button>
        </div>
      </div>
    </div>
  )
}

export interface PrintDialogProps {
  document: PrintDocument
  /** 默认「保留拼音」取值；只用于本次弹层，不落库。 */
  readerPinyinVisible: boolean
  /** 成功/取消/失败都会回调；弹层关闭，打印根已由 usePrint 移除。 */
  onClose(outcome?: PrintOutcome): void
}

export function PrintDialog({
  document,
  readerPinyinVisible,
  onClose,
}: PrintDialogProps): React.JSX.Element {
  const [includePinyin, setIncludePinyin] = useState(readerPinyinVisible)
  const { busy, start } = usePrint(document)

  const run = (mode: PrintMode): void => {
    void (async () => {
      const outcome = await start({
        mode,
        includePinyin,
        ...(mode === 'pdf' ? { suggestedFileName: suggestedPdfFileName(document.title) } : {}),
      })
      onClose(outcome)
    })()
  }

  return (
    <PrintDialogView
      includePinyin={includePinyin}
      busy={busy}
      onTogglePinyin={setIncludePinyin}
      onSystemPrint={() => run('system')}
      onExportPdf={() => run('pdf')}
      onClose={() => onClose()}
    />
  )
}
