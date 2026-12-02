/**
 * 设置占位（30 号票实现）。
 *
 * 稳定接缝：`onBack` 返回书架；`onLibraryChanged` 供导入故事库成功后
 * bump `libraryVersion`，使书架自动重取。30 号票可整体重写本文件内容，
 * 但请保持 props 契约不变。
 */
export interface SettingsProps {
  onBack(): void
  onLibraryChanged(): void
}

export function Settings(props: SettingsProps) {
  return (
    <section data-testid="settings-view" className="min-h-screen bg-paper">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-7 py-4">
        <button
          type="button"
          data-testid="settings-back"
          onClick={props.onBack}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-muted transition-colors hover:border-ink hover:text-ink"
        >
          ← 返回书架
        </button>
        <span className="font-story text-sm tracking-[0.08em] text-muted">小故事工坊</span>
      </header>
      <div className="mx-auto w-full max-w-[720px] px-7 py-10">
        <h1 className="font-story text-2xl text-ink">设置</h1>
        <p className="mt-2 text-sm text-muted">接口配置与数据管理将在后续版本接入。</p>
      </div>
    </section>
  )
}
