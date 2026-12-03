import { useEffect, useRef, useState } from 'react'
import type { StorySummary } from '@core/contracts'
import { THEME_TAGS } from '@core/rules/tags'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { IpcCallError, call } from '../lib/ipc'
import {
  deleteErrorText,
  libraryErrorText,
  resolveLibraryEmptyState,
  toggleTagSelection,
  toStoryCard,
  type LibraryErrorText,
} from './library-state'

/**
 * 书架视图（spec §7.2）。
 *
 * 数据每次由 `story:list` 拉取；筛选交给 SQLite JSON1，不在前端过滤，
 * 也不在本地重排（后端已按 `created_at DESC`）。`libraryVersion` 由 App
 * 在导入/生成完成后 bump，这里只负责在它变化时重取。
 *
 * 28/29/30 并行开工时只改各自视图文件；本文件是票 27 的实质内容。
 */
export interface LibraryProps {
  /** 刷新信号：导入成功、生成完成等入口统一 bump。 */
  libraryVersion: number
  onOpenStory(storyId: string): void
  onCreateStory(): void
  onOpenSettings(): void
}

export function Library(props: LibraryProps) {
  const { libraryVersion, onOpenStory, onCreateStory, onOpenSettings } = props

  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [stories, setStories] = useState<StorySummary[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<LibraryErrorText | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [pendingDelete, setPendingDelete] = useState<StorySummary | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<{ storyId: string; text: string } | null>(null)
  /** 删除成功后的重新拉取落地时，把焦点移回书架标题（空态移到主按钮）。 */
  const focusAfterReloadRef = useRef(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const emptyPrimaryRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    const input = selectedTag === null ? {} : { tag: selectedTag }
    call(() => window.storiette.listStories(input))
      .then((list) => {
        if (cancelled) {
          return
        }
        setStories(list)
        setLoading(false)
        if (focusAfterReloadRef.current) {
          focusAfterReloadRef.current = false
          setFocusRequest((request) => request + 1)
        }
      })
      .catch((caught: unknown) => {
        if (cancelled) {
          return
        }
        setError(libraryErrorText(caught instanceof IpcCallError ? caught.code : null))
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [libraryVersion, selectedTag, reloadKey])

  // 删除成功、列表重新拉取完成后移动焦点；只在 focusRequest 变化时执行。
  useEffect(() => {
    if (focusRequest === 0 || stories === null) {
      return
    }
    if (resolveLibraryEmptyState(stories.length, selectedTag) === 'empty-library') {
      emptyPrimaryRef.current?.focus()
    } else {
      titleRef.current?.focus()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅响应一次删除后的聚焦请求
  }, [focusRequest])

  const requestDelete = (story: StorySummary): void => {
    setDeleteError(null)
    setPendingDelete(story)
  }

  const cancelDelete = (): void => {
    if (!deleting) {
      setPendingDelete(null)
    }
  }

  const confirmDelete = async (): Promise<void> => {
    const target = pendingDelete
    if (target === null || deleting) {
      return
    }
    setDeleting(true)
    try {
      await call(() => window.storiette.deleteStory({ storyId: target.id }))
      setDeleting(false)
      setPendingDelete(null)
      setDeleteError(null)
      focusAfterReloadRef.current = true
      setReloadKey((key) => key + 1)
    } catch (caught) {
      setDeleting(false)
      setPendingDelete(null)
      setDeleteError({
        storyId: target.id,
        text: deleteErrorText(caught instanceof IpcCallError ? caught.code : null),
      })
    }
  }

  const emptyState = stories === null ? null : resolveLibraryEmptyState(stories.length, selectedTag)
  const updating = loading && stories !== null
  const countText =
    stories === null
      ? '正在读取…'
      : updating
        ? `${stories.length} 篇故事 · 正在更新…`
        : `${stories.length} 篇故事`

  return (
    <div data-testid="library-view" className="min-h-screen">
      <header className="flex items-center justify-between px-7 py-4">
        <span className="font-story text-lg tracking-[0.08em] text-ink">小故事工坊</span>
        <button
          type="button"
          data-testid="library-settings"
          onClick={onOpenSettings}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-muted transition-colors hover:border-ink hover:text-ink"
        >
          设置
        </button>
      </header>

      <main className="mx-auto w-full max-w-[1080px] px-7 pb-36">
        <div className="mb-4 flex items-baseline gap-3">
          <h1
            ref={titleRef}
            tabIndex={-1}
            data-testid="library-title"
            className="font-story text-2xl text-ink focus:outline-none"
          >
            书架
          </h1>
          <span role="status" aria-live="polite" className="text-xs text-muted">
            {countText}
          </span>
        </div>

        <div className="mb-6 flex flex-wrap gap-2">
          {THEME_TAGS.map((tag) => {
            const selected = selectedTag === tag.name
            return (
              <button
                key={tag.name}
                type="button"
                data-testid="tag-chip"
                data-tag={tag.name}
                aria-pressed={selected}
                onClick={() => setSelectedTag((current) => toggleTagSelection(current, tag.name))}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                  selected
                    ? 'border-accent bg-accent text-white'
                    : 'border-line bg-card text-muted hover:border-ink hover:text-ink'
                }`}
              >
                {tag.name}
              </button>
            )
          })}
        </div>

        {error !== null ? (
          <section
            role="alert"
            data-testid="library-error"
            className="rounded-2xl border border-line bg-card px-6 py-12 text-center"
          >
            <h2 className="text-base font-semibold text-ink">{error.title}</h2>
            <p className="mt-1.5 text-sm text-muted">{error.detail}</p>
            <button
              type="button"
              data-testid="library-retry"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-5 rounded-full bg-ink px-5 py-2 text-sm text-white transition-opacity hover:opacity-85"
            >
              重试
            </button>
          </section>
        ) : stories === null ? (
          <LibrarySkeleton />
        ) : emptyState === 'empty-library' ? (
          <section
            data-testid="empty-library"
            className="rounded-2xl border border-dashed border-[#a8a29e] bg-card px-6 py-12 text-center"
          >
            <h2 className="text-base font-semibold text-ink">书架还空着</h2>
            <p className="mt-1.5 text-sm text-muted">写下第一篇故事，让它住进书架吧。</p>
            <button
              ref={emptyPrimaryRef}
              type="button"
              data-testid="write-first-story"
              onClick={onCreateStory}
              className="mt-5 rounded-full bg-ink px-5 py-2 text-sm text-white transition-opacity hover:opacity-85"
            >
              写第一篇故事
            </button>
          </section>
        ) : emptyState === 'empty-filter' ? (
          <section
            data-testid="empty-filter"
            className="rounded-2xl border border-dashed border-[#a8a29e] bg-card px-6 py-12 text-center"
          >
            <h2 className="text-base font-semibold text-ink">没有主题为「{selectedTag}」的故事</h2>
            <p className="mt-1.5 text-sm text-muted">换一个标签看看，或恢复全部故事。</p>
            <button
              type="button"
              data-testid="clear-filter"
              onClick={() => setSelectedTag(null)}
              className="mt-5 rounded-full border border-ink px-5 py-2 text-sm text-ink transition-colors hover:bg-ink hover:text-white"
            >
              清除筛选
            </button>
          </section>
        ) : (
          <div
            aria-busy={loading}
            className={updating ? 'opacity-60 transition-opacity' : 'transition-opacity'}
          >
            <div className="story-grid">
              {stories.map((story) => (
                <StoryCard
                  key={story.id}
                  story={story}
                  deleteError={deleteError?.storyId === story.id ? deleteError.text : null}
                  onOpen={onOpenStory}
                  onDelete={requestDelete}
                />
              ))}
            </div>
          </div>
        )}
      </main>

      <button
        type="button"
        data-testid="library-fab"
        onClick={onCreateStory}
        className="fixed bottom-7 right-7 z-40 rounded-full bg-ink px-6 py-3 text-sm text-white shadow-lg shadow-black/20 transition-colors hover:bg-[#1c1917]"
      >
        ＋ 写新故事
      </button>

      {pendingDelete !== null ? (
        <ConfirmDialog
          title={`删除《${pendingDelete.title}》？`}
          cancelLabel="取消"
          confirmLabel={deleting ? '正在删除…' : '删除'}
          busy={deleting}
          tone="danger"
          testId="delete-confirm"
          cancelTestId="delete-cancel"
          confirmTestId="delete-confirm-button"
          onCancel={cancelDelete}
          onConfirm={() => void confirmDelete()}
        >
          <p>删除后不可恢复，插图会一并删除。</p>
          <p className="mt-1.5 text-xs">{toStoryCard(pendingDelete).metaText}</p>
        </ConfirmDialog>
      ) : null}
    </div>
  )
}

interface StoryCardProps {
  story: StorySummary
  deleteError: string | null
  onOpen(storyId: string): void
  onDelete(story: StorySummary): void
}

function StoryCard({ story, deleteError, onOpen, onDelete }: StoryCardProps) {
  const card = toStoryCard(story)

  return (
    <div className="group relative">
      <button
        type="button"
        data-testid="story-card"
        onClick={() => onOpen(card.id)}
        className="flex w-full flex-col overflow-hidden rounded-xl border border-line bg-card text-left shadow-sm transition hover:-translate-y-0.5 hover:border-accent hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <StoryCover url={card.coverUrl} title={card.title} />
        <div className="flex flex-1 flex-col gap-2 px-3.5 py-3">
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-ink">{card.title}</h3>
          <div className="flex flex-wrap gap-1">
            <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-medium text-accent">
              {card.mainTag}
            </span>
            {card.subTags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted"
              >
                {tag}
              </span>
            ))}
          </div>
          <p className="mt-auto pt-1 text-[11px] tabular-nums text-muted">{card.metaText}</p>
        </div>
      </button>

      {/* 与打开卡片的主按钮是兄弟节点：不嵌套按钮，不触发展开故事。 */}
      <button
        type="button"
        data-testid="story-delete"
        aria-label={`删除《${card.title}》`}
        title="删除"
        onClick={() => onDelete(story)}
        className="absolute right-2 top-2 z-10 rounded-full border border-line bg-card px-2 py-1 text-xs text-muted opacity-0 shadow-sm transition-opacity hover:border-[#a4432f] hover:text-[#a4432f] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent group-hover:opacity-100 group-focus-within:opacity-100"
      >
        删除
      </button>

      {deleteError !== null ? (
        <p
          role="alert"
          data-testid="delete-error"
          className="mt-1.5 rounded-lg border border-[#d6bda6] bg-[#f7eee4] px-2.5 py-1.5 text-xs text-[#7c4a2d]"
        >
          {deleteError}
        </p>
      ) : null}
    </div>
  )
}

function StoryCover({ url, title }: { url: string; title: string }) {
  const [failed, setFailed] = useState(false)

  return (
    <div className="aspect-[4/3] w-full overflow-hidden bg-[#e7e2d4]">
      {failed ? (
        <div className="flex h-full items-center justify-center text-xs text-muted">
          封面暂不可用
        </div>
      ) : (
        <img
          src={url}
          alt={`《${title}》封面`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  )
}

function LibrarySkeleton() {
  return (
    <div data-testid="library-skeleton" aria-hidden="true" className="story-grid">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="overflow-hidden rounded-xl border border-line bg-card">
          <div className="aspect-[4/3] animate-pulse bg-line/70" />
          <div className="space-y-2 px-3.5 py-3">
            <div className="h-4 w-3/4 animate-pulse rounded bg-line/70" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-line/50" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-line/50" />
          </div>
        </div>
      ))}
    </div>
  )
}
