import { useCallback, useState } from 'react'
import { Library } from './views/Library'
import { Reader } from './views/Reader'
import { Settings } from './views/Settings'
import { Studio } from './views/Studio'

/**
 * 渲染层外壳（spec §7.1）：无常驻侧栏/顶栏，书架即首页。
 *
 * 视图切换只用 React 状态，不引入路由库；`libraryVersion` 是刷新信号，
 * 不把故事列表提升到 App（各视图自己经 IPC 拉取）。子视图只通过稳定
 * props 契约与外壳通信，28/29/30 可并行替换各自视图文件。
 */
type AppView = 'library' | 'studio' | 'reader' | 'settings'

export function App() {
  const [view, setView] = useState<AppView>('library')
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null)
  const [libraryVersion, setLibraryVersion] = useState(0)

  const bumpLibraryVersion = useCallback(() => {
    setLibraryVersion((version) => version + 1)
  }, [])

  const showLibrary = useCallback(() => {
    setSelectedStoryId(null)
    setView('library')
  }, [])

  const openStory = useCallback((storyId: string) => {
    setSelectedStoryId(storyId)
    setView('reader')
  }, [])

  const openStudio = useCallback(() => {
    setView('studio')
  }, [])

  const openSettings = useCallback(() => {
    setView('settings')
  }, [])

  if (view === 'studio') {
    return (
      <Studio
        onBack={showLibrary}
        onLibraryChanged={bumpLibraryVersion}
        onOpenStory={openStory}
        onOpenSettings={openSettings}
      />
    )
  }

  if (view === 'settings') {
    return <Settings onBack={showLibrary} onLibraryChanged={bumpLibraryVersion} />
  }

  if (view === 'reader' && selectedStoryId !== null) {
    return <Reader storyId={selectedStoryId} onBack={showLibrary} />
  }

  // 默认书架；阅读器缺少 storyId 时也回落到书架，避免空白壳。
  return (
    <Library
      libraryVersion={libraryVersion}
      onOpenStory={openStory}
      onCreateStory={openStudio}
      onOpenSettings={openSettings}
    />
  )
}
