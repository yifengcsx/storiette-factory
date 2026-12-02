/**
 * 创作台占位（28 号票实现）。
 *
 * 本票只提供稳定导航接缝：App 只依赖这些 props，不依赖视图内部实现。
 * 28 号票可整体重写本文件内容，但请保持以下 props 契约不变：
 * - `onBack`：返回书架（离开生成会话需确认，由 28 内部处理）
 * - `onLibraryChanged`：生成完成/换一篇后通知 App bump `libraryVersion`
 * - `onOpenStory`：成品预览「去阅读」
 * - `onOpenSettings`：失败态「前往设置」
 */
export interface StudioProps {
  onBack(): void
  onLibraryChanged(): void
  onOpenStory(storyId: string): void
  onOpenSettings(): void
}

export function Studio(props: StudioProps) {
  return (
    <section data-testid="studio-view" className="min-h-screen bg-paper">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-7 py-4">
        <button
          type="button"
          data-testid="studio-back"
          onClick={props.onBack}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-muted transition-colors hover:border-ink hover:text-ink"
        >
          ← 返回书架
        </button>
        <span className="font-story text-sm tracking-[0.08em] text-muted">小故事工坊</span>
      </header>
      <div className="mx-auto w-full max-w-[760px] px-7 py-10">
        <h1 className="font-story text-2xl text-ink">创作台</h1>
        <p className="mt-2 text-sm text-muted">创作流程将在后续版本接入。</p>
      </div>
    </section>
  )
}
