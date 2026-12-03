import { useEffect, useId, useRef, type ReactNode } from 'react'

/**
 * 渲染层共享二次确认框（v1.1 11 号票）。
 *
 * 书架删除与创作台离开/取消共用：标题、正文、按钮文案、busy 与警示样式
 * 由调用方给出；默认焦点在「取消」，Esc 与点击遮罩都取消。test id 由
 * 调用方指定，保留创作台既有 E2E 契约。
 *
 * 组件本身不持有业务状态；`busy` 为 true 时取消/确认都禁用，避免重复提交。
 */
export interface ConfirmDialogProps {
  title: string
  children: ReactNode
  cancelLabel: string
  confirmLabel: string
  busy: boolean
  /** 确认按钮使用警示色（删除等不可恢复操作）。 */
  tone?: 'default' | 'danger'
  testId?: string
  cancelTestId?: string
  confirmTestId?: string
  onCancel(): void
  onConfirm(): void
}

const PRIMARY_BUTTON =
  'rounded-full bg-ink px-5 py-2 text-sm text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40'
const DANGER_BUTTON =
  'rounded-full bg-[#a4432f] px-5 py-2 text-sm text-white transition-colors hover:bg-[#8f3a29] disabled:cursor-not-allowed disabled:opacity-40'
const SECONDARY_BUTTON =
  'rounded-full border border-line bg-card px-5 py-2 text-sm text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40'

export function ConfirmDialog(props: ConfirmDialogProps) {
  const {
    title,
    children,
    cancelLabel,
    confirmLabel,
    busy,
    tone = 'default',
    testId = 'confirm-dialog',
    cancelTestId = 'confirm-dialog-cancel',
    confirmTestId = 'confirm-dialog-confirm',
    onCancel,
    onConfirm,
  } = props
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  // 默认焦点在「取消」：误按回车不会触发不可恢复操作。
  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 px-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel()
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        className="w-full max-w-sm rounded-2xl border border-line bg-card px-6 py-5 shadow-xl"
      >
        <h2 id={titleId} className="font-story text-lg text-ink">
          {title}
        </h2>
        <div className="mt-2 text-sm text-muted">{children}</div>
        <div className="mt-5 flex justify-end gap-3">
          <button
            ref={cancelRef}
            type="button"
            data-testid={cancelTestId}
            onClick={onCancel}
            disabled={busy}
            className={SECONDARY_BUTTON}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid={confirmTestId}
            onClick={onConfirm}
            disabled={busy}
            className={tone === 'danger' ? DANGER_BUTTON : PRIMARY_BUTTON}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
