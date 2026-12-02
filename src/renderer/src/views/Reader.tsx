/**
 * 阅读器占位（29 号票实现）。
 *
 * 稳定接缝：`storyId` 由 App 传入（书架卡片点击），`onBack` 返回书架。
 * 29 号票可整体重写本文件内容，但请保持 props 契约不变。
 */
export interface ReaderProps {
  storyId: string
  onBack(): void
}

export function Reader(props: ReaderProps) {
  return (
    <section data-testid="reader-view" className="min-h-screen bg-paper">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-7 py-4">
        <button
          type="button"
          data-testid="reader-back"
          onClick={props.onBack}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-muted transition-colors hover:border-ink hover:text-ink"
        >
          ← 返回书架
        </button>
        <span className="font-story text-sm tracking-[0.08em] text-muted">小故事工坊</span>
      </header>
      <div className="mx-auto w-full max-w-[560px] px-7 py-10">
        <h1 className="font-story text-2xl text-ink">阅读器</h1>
        <p className="mt-2 text-sm text-muted">故事内容将在后续版本接入（{props.storyId}）。</p>
      </div>
    </section>
  )
}
