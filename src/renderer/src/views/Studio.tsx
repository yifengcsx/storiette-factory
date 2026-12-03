import { Fragment, useEffect, useRef, useState } from 'react'
import type {
  ActiveGenerationView,
  AgeBand,
  FailureReason,
  FailureStage,
  GenerateInput,
  GenerationEvent,
  GenerationMode,
  GenerationPhase,
  IllustrationStatus,
  PrintDocument,
  ProtagonistType,
  StoryDetail,
  StoryImage,
  StorySummary,
} from '@core/contracts'
import { MOTIF_CLUSTERS, type ThemeTagName } from '@core/rules/tags'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { IpcCallError, call } from '../lib/ipc'
import { PrintDialog } from '../print/PrintDialog'
import type { PrintOutcome } from '../print/print-flow'
import {
  AGE_BAND_OPTIONS,
  INSPIRATION_MAX_CHARS,
  RECOVERY_QUERY_FAILED_NOTICE,
  RECOVERY_QUERY_RETRY_LABEL,
  SLOT_STATUS_LABELS,
  SLOW_TEXT_WAIT_MESSAGE,
  applyIllustrationEvent,
  canCreateFromInspiration,
  canSkipIllustration,
  canStartCreation,
  countSkippedSlots,
  describeMissingSettings,
  failureReasonLabel,
  failureStageLabel,
  formatElapsed,
  generationSummaryText,
  illustrationProgress,
  illustrationProgressText,
  inspirationLength,
  isSlowTextWait,
  MAX_PREFERRED_TAGS,
  phaseLabel,
  preferredTagsCountLabel,
  previewMetaText,
  PROTAGONIST_TYPE_DEFAULT,
  PROTAGONIST_TYPE_OPTIONS,
  recoveryBanner,
  safeServiceMessage,
  skippedSlotsNote,
  slotElapsedMs,
  togglePreferredTag,
  waitObjectLabel,
  type IllustrationSlot,
  type RecoveryQueryState,
} from './studio-state'

/**
 * 创作台（spec §7.3）：输入 → 生成中 → 成品预览 / 失败四态。
 *
 * 只消费 `story:generation-event`，事件按当前 generationId 过滤；插图槽位
 * 用 generationId（会话级过滤）+ sceneIndex（upsert）双键维护。所有 IPC 经
 * `call()` 解包，界面只显示中文消息，不展示堆栈、密钥或绝对路径。
 *
 * props 契约由 27 号票固定，本票不改 App。
 */
export interface StudioProps {
  onBack(): void
  onLibraryChanged(): void
  onOpenStory(storyId: string): void
  onOpenSettings(): void
}

type StudioScreen = 'input' | 'generating' | 'preview' | 'failed'
type ConfirmIntent = 'library' | 'input'

/**
 * 生成中会话。本次启动的会话有输入快照；窗口重载恢复的会话只有 id，
 * 因而不写摘要里的年龄带/方向（spec §5）。
 */
type ActiveGeneration =
  | {
      source: 'started'
      id: string
      ageBand: AgeBand
      mode: GenerationMode
      /** trim 后原文；随机惊喜为空串。 */
      inspiration: string
      /** 本次随机惊喜的主题方向；灵感模式为空数组。 */
      preferredTags: ThemeTagName[]
      /** 本次随机惊喜的主角类型；灵感模式为默认 any。 */
      protagonistType: ProtagonistType
    }
  | { source: 'recovered'; id: string }

interface StartErrorView {
  message: string
  missing: string[]
  showSettings: boolean
}

interface FailureView {
  stage: FailureStage
  reason: FailureReason
  elapsedMs: number
  message: string
  missing: string[]
}

interface PreviewView {
  summary: StorySummary
  detail: StoryDetail | null
  detailError: string | null
  skipped: number
  /** 本次生成输入快照；供「换一篇」复用方向（恢复会话为 null）。 */
  input: GenerateInput | null
}

interface PrintSessionView {
  document: PrintDocument
  pinyinDefault: boolean
}

const PRIMARY_BUTTON =
  'rounded-full bg-ink px-5 py-2 text-sm text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40'
const SECONDARY_BUTTON =
  'rounded-full border border-line bg-card px-5 py-2 text-sm text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40'
const GHOST_BUTTON =
  'rounded-full px-4 py-2 text-sm text-muted transition-colors hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
const SMALL_BUTTON =
  'rounded-full border border-line bg-card px-3 py-1 text-xs text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40'

const WARNING_BOX =
  'rounded-xl border border-[#d6bda6] bg-[#f7eee4] px-4 py-3 text-sm text-[#7c4a2d]'

function messageFromError(error: unknown): string {
  return safeServiceMessage(error instanceof IpcCallError ? error.message : undefined)
}

function codeFromError(error: unknown): string {
  if (error instanceof IpcCallError) {
    return error.code
  }
  return error instanceof Error ? error.name : 'unknown'
}

/** 本次生成输入快照（含方向），随成品预览保留供「换一篇」复用；恢复会话没有快照。 */
function generationInputOf(active: ActiveGeneration): GenerateInput | null {
  if (active.source === 'recovered') {
    return null
  }
  const input: GenerateInput = { ageBand: active.ageBand, mode: active.mode }
  if (active.mode === 'inspiration' && active.inspiration.length > 0) {
    input.inspiration = active.inspiration
  }
  if (active.preferredTags.length > 0) {
    input.preferredTags = [...active.preferredTags]
  }
  if (active.protagonistType !== PROTAGONIST_TYPE_DEFAULT) {
    input.protagonistType = active.protagonistType
  }
  return input
}

/** 恢复会话没有输入快照时，「换一篇」退回成品元数据（不含方向）。 */
function regenerateInputFromDetail(detail: StoryDetail): GenerateInput {
  const input: GenerateInput = {
    ageBand: detail.ageBand,
    mode: detail.mode,
    regenerate: true,
  }
  const inspiration = (detail.inspiration ?? '').trim()
  if (detail.mode === 'inspiration' && inspiration.length > 0) {
    input.inspiration = inspiration
  }
  return input
}

export function Studio(props: StudioProps) {
  const { onBack, onLibraryChanged, onOpenStory, onOpenSettings } = props

  const [screen, setScreen] = useState<StudioScreen>('input')
  const [ageBand, setAgeBand] = useState<AgeBand>('6-7')
  const [inspiration, setInspiration] = useState('')
  /** 随机惊喜方向与主角类型：本次创作台会话内保留（换一篇/修改灵感不丢），不跨重启。 */
  const [preferredTags, setPreferredTags] = useState<ThemeTagName[]>([])
  const [protagonistType, setProtagonistType] = useState<ProtagonistType>(PROTAGONIST_TYPE_DEFAULT)
  const [lastMode, setLastMode] = useState<GenerationMode | null>(null)
  const [starting, setStarting] = useState(false)
  const [phase, setPhase] = useState<GenerationPhase>('generating')
  const [slots, setSlots] = useState<IllustrationSlot[]>([])
  const [slotBusy, setSlotBusy] = useState<ReadonlySet<number>>(() => new Set())
  const [slotErrors, setSlotErrors] = useState<Readonly<Record<number, string>>>({})
  const [startError, setStartError] = useState<StartErrorView | null>(null)
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null)
  const [failure, setFailure] = useState<FailureView | null>(null)
  const [failureActionError, setFailureActionError] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewView | null>(null)
  const [confirmIntent, setConfirmIntent] = useState<ConfirmIntent | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [editing, setEditing] = useState(false)
  const [printSession, setPrintSession] = useState<PrintSessionView | null>(null)
  const [printLoading, setPrintLoading] = useState(false)
  const [printNotice, setPrintNotice] = useState<string | null>(null)
  /** 本次运行起点（含重试）；null 表示不在计时。 */
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  /** 恢复入口：挂载时查询到的未完成会话；null 表示没有。 */
  const [recovery, setRecovery] = useState<ActiveGenerationView | null>(null)
  const [recoveryQuery, setRecoveryQuery] = useState<RecoveryQueryState>('loading')
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null)
  const [recoveryActionError, setRecoveryActionError] = useState<string | null>(null)
  const [recoveryBusy, setRecoveryBusy] = useState(false)

  const activeRef = useRef<ActiveGeneration | null>(null)
  const slotsRef = useRef<IllustrationSlot[]>([])
  const startingRef = useRef(false)
  const startLockRef = useRef(false)
  const bufferedEventsRef = useRef<GenerationEvent[]>([])
  const pinyinVisibleRef = useRef(true)
  const callbacksRef = useRef({ onBack, onLibraryChanged, onOpenStory, onOpenSettings })
  callbacksRef.current = { onBack, onLibraryChanged, onOpenStory, onOpenSettings }
  const handleEventRef = useRef<(event: GenerationEvent) => void>(() => {})

  const applySlots = (next: IllustrationSlot[]): void => {
    slotsRef.current = next
    setSlots(next)
  }

  const resetSlotState = (): void => {
    applySlots([])
    setSlotBusy(new Set())
    setSlotErrors({})
  }

  const loadPreviewDetail = async (storyId: string): Promise<void> => {
    try {
      const detail = await call(() => window.storiette.loadStory({ storyId }))
      setPreview((current) =>
        current !== null && current.summary.id === storyId
          ? { ...current, detail, detailError: null }
          : current,
      )
    } catch (error) {
      const message = messageFromError(error)
      setPreview((current) =>
        current !== null && current.summary.id === storyId
          ? { ...current, detail: null, detailError: message }
          : current,
      )
    }
  }

  const handleEvent = (event: GenerationEvent): void => {
    const active = activeRef.current
    if (active === null) {
      if (startingRef.current) {
        bufferedEventsRef.current.push(event)
      }
      return
    }
    if (event.generationId !== active.id) {
      return
    }

    switch (event.type) {
      case 'state':
        setPhase(event.phase)
        return
      case 'illustration':
        applySlots(applyIllustrationEvent(slotsRef.current, event, Date.now()))
        return
      case 'done':
        activeRef.current = null
        setConfirmIntent(null)
        setRecovery(null)
        setRunStartedAt(null)
        setScreen('preview')
        setPreview({
          summary: event.story,
          detail: null,
          detailError: null,
          skipped: countSkippedSlots(slotsRef.current),
          input: generationInputOf(active),
        })
        callbacksRef.current.onLibraryChanged()
        void loadPreviewDetail(event.story.id)
        return
      case 'failed':
        setConfirmIntent(null)
        setFailure({
          stage: event.stage,
          reason: event.reason,
          elapsedMs: event.elapsedMs,
          message: safeServiceMessage(event.error.message),
          missing: describeMissingSettings(event.error.details),
        })
        setFailureActionError(null)
        setScreen('failed')
        return
      case 'cancelled':
        activeRef.current = null
        setConfirmIntent(null)
        setRecovery(null)
        setRunStartedAt(null)
        setPhase('generating')
        setFailure(null)
        setFailureActionError(null)
        resetSlotState()
        setScreen('input')
        return
    }
  }

  handleEventRef.current = handleEvent

  useEffect(() => {
    const unsubscribe = window.storiette.onGenerationEvent((event) => handleEventRef.current(event))
    return unsubscribe
  }, [])

  // 恢复入口：挂载时查询一次未完成会话（spec §5）；查询失败按无会话处理。
  const queryActiveGeneration = async (): Promise<void> => {
    setRecoveryQuery('loading')
    setRecoveryNotice(null)
    try {
      const view = await call(() => window.storiette.getActiveGeneration())
      setRecovery(view)
      setRecoveryQuery('done')
    } catch (error) {
      console.warn('[studio] getActiveGeneration 失败', codeFromError(error))
      setRecovery(null)
      setRecoveryQuery('error')
      setRecoveryNotice(RECOVERY_QUERY_FAILED_NOTICE)
    }
  }

  useEffect(() => {
    void queryActiveGeneration()
    // 只在挂载时查询；失败后的重试由横幅按钮触发。
  }, [])

  // 生成中每秒刷新本地已耗时；离开生成态或卸载时清理，避免定时器泄漏。
  useEffect(() => {
    if (screen !== 'generating' || runStartedAt === null) {
      return
    }
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [screen, runStartedAt])

  useEffect(() => {
    let disposed = false
    call(() => window.storiette.getSettings())
      .then((settings) => {
        if (disposed) {
          return
        }
        pinyinVisibleRef.current = settings.reader.pinyinVisible
      })
      .catch((error: unknown) => {
        if (disposed) {
          return
        }
        console.warn('[studio] settings:get 失败', codeFromError(error))
        setSettingsNotice('读取偏好失败，已使用默认设置；不影响创作。')
      })
    return () => {
      disposed = true
    }
  }, [])

  const changeAgeBand = (next: AgeBand): void => {
    if (screen !== 'input' || starting || next === ageBand) {
      return
    }
    setAgeBand(next)
  }

  const startGeneration = async (
    input: GenerateInput,
    sourceInspiration: string,
  ): Promise<void> => {
    if (startLockRef.current) {
      return
    }
    startLockRef.current = true
    startingRef.current = true
    bufferedEventsRef.current = []
    setStarting(true)
    setStartError(null)
    setPrintNotice(null)
    const startedAt = Date.now()
    setRunStartedAt(startedAt)
    setNowMs(startedAt)

    try {
      const result = await call(() => window.storiette.generate(input))
      const active: ActiveGeneration = {
        source: 'started',
        id: result.generationId,
        ageBand: input.ageBand,
        mode: input.mode,
        inspiration: sourceInspiration,
        preferredTags: input.preferredTags ?? [],
        protagonistType: input.protagonistType ?? PROTAGONIST_TYPE_DEFAULT,
      }
      activeRef.current = active
      setRecovery(null)
      setRecoveryNotice(null)
      setRecoveryActionError(null)
      resetSlotState()
      setFailure(null)
      setFailureActionError(null)
      setPreview(null)
      setPhase('generating')
      setLastMode(input.mode)
      setAgeBand(input.ageBand)
      setScreen('generating')
      startingRef.current = false

      const buffered = bufferedEventsRef.current
      bufferedEventsRef.current = []
      for (const event of buffered) {
        handleEventRef.current(event)
      }
    } catch (error) {
      startingRef.current = false
      bufferedEventsRef.current = []
      setRunStartedAt(null)
      if (error instanceof IpcCallError) {
        setStartError({
          message: safeServiceMessage(error.message),
          missing: describeMissingSettings(error.details),
          showSettings: error.code === 'E_CONFIG_MISSING',
        })
      } else {
        setStartError({
          message: safeServiceMessage(undefined),
          missing: [],
          showSettings: false,
        })
      }
    } finally {
      startLockRef.current = false
      startingRef.current = false
      setStarting(false)
    }
  }

  const createFromInspiration = (): void => {
    if (!canCreateFromInspiration(inspiration) || starting) {
      return
    }
    const text = inspiration.trim()
    void startGeneration({ ageBand, mode: 'inspiration', inspiration: text }, text)
  }

  const createSurprise = (): void => {
    if (starting) {
      return
    }
    const input: GenerateInput = { ageBand, mode: 'surprise' }
    if (preferredTags.length > 0) {
      input.preferredTags = [...preferredTags]
    }
    if (protagonistType !== PROTAGONIST_TYPE_DEFAULT) {
      input.protagonistType = protagonistType
    }
    void startGeneration(input, '')
  }

  const toggleDirection = (tag: ThemeTagName): void => {
    setPreferredTags((current) => togglePreferredTag(current, tag))
  }

  const clearDirection = (): void => {
    setPreferredTags([])
  }

  const cancelActiveSession = async (): Promise<void> => {
    const active = activeRef.current
    if (active === null) {
      return
    }
    try {
      await call(() => window.storiette.cancelGeneration({ generationId: active.id }))
    } catch (error) {
      // 会话可能已终态（例如刚好 done）；离开流程仍继续，只记日志。
      console.warn('[studio] cancelGeneration 未成功', codeFromError(error))
    } finally {
      // `cancelled` 事件可能已先一步清理；只在仍是同一会话时兜底。
      if (activeRef.current?.id === active.id) {
        activeRef.current = null
        resetSlotState()
      }
      setRunStartedAt(null)
    }
  }

  /**
   * 恢复入口与「返回输入」共用的结果清理：槽位、失败与失败动作错误。
   * 取消恢复只回输入屏，不碰预览与启动错误。
   */
  const clearRunResults = (): void => {
    resetSlotState()
    setFailure(null)
    setFailureActionError(null)
  }

  /**
   * 回到「可重新开始」的视图基线（spec §5）：在清理结果之外，连同上一次的
   * 成品预览与启动错误；屏幕、阶段与计时由调用方收尾。
   */
  const resetRunView = (): void => {
    clearRunResults()
    setPreview(null)
    setStartError(null)
  }

  /** 接管恢复的会话：清干净旧视图后进入生成屏；历史槽位与耗时都不补发。 */
  const enterRecoveredGeneration = (nextPhase: GenerationPhase): void => {
    resetRunView()
    setPhase(nextPhase)
    setRecovery(null)
    setScreen('generating')
  }

  /** 继续等待：接管进行中会话的生成屏；历史槽位与耗时都不补发。 */
  const resumeRecovery = (): void => {
    if (recovery === null || recovery.phase === 'failed' || recoveryBusy) {
      return
    }
    const startedAt = Date.now()
    setRunStartedAt(startedAt)
    setNowMs(startedAt)
    activeRef.current = { source: 'recovered', id: recovery.generationId }
    enterRecoveredGeneration(recovery.phase)
    setLastMode(null)
    setRecoveryActionError(null)
  }

  /** 恢复的失败会话重试：复用原会话；失败事件会带来新的失败原因。 */
  const retryRecovery = async (): Promise<void> => {
    if (recovery === null || recovery.phase !== 'failed' || recoveryBusy) {
      return
    }
    const generationId = recovery.generationId
    const stage = recovery.failureStage
    setRecoveryBusy(true)
    setRecoveryActionError(null)
    const startedAt = Date.now()
    setRunStartedAt(startedAt)
    setNowMs(startedAt)
    try {
      await call(() => window.storiette.retryGeneration({ generationId }))
      activeRef.current = { source: 'recovered', id: generationId }
      enterRecoveredGeneration(stage === 'illustration' ? 'illustrating' : 'generating')
    } catch (error) {
      setRunStartedAt(null)
      setRecoveryActionError(messageFromError(error))
    } finally {
      setRecoveryBusy(false)
    }
  }

  /** 恢复横幅里的取消：清理临时文件并释放会话；已终态视为完成。 */
  const cancelRecovery = async (): Promise<void> => {
    if (recovery === null || recoveryBusy) {
      return
    }
    const generationId = recovery.generationId
    setRecoveryBusy(true)
    setRecoveryActionError(null)
    try {
      await call(() => window.storiette.cancelGeneration({ generationId }))
      setRecovery(null)
      clearRunResults()
      setScreen('input')
      setPhase('generating')
      setRunStartedAt(null)
    } catch (error) {
      const code = codeFromError(error)
      if (code === 'E_NOT_FOUND' || code === 'E_CANCELLED') {
        // 会话已结束（例如恰好完成入库）：横幅失去意义，直接清掉。
        setRecovery(null)
        return
      }
      setRecoveryActionError(messageFromError(error))
    } finally {
      setRecoveryBusy(false)
    }
  }

  const resetToInput = (): void => {
    setScreen('input')
    setPhase('generating')
    setRunStartedAt(null)
    resetRunView()
    setPrintNotice(null)
    setRecovery(null)
    setRecoveryNotice(null)
    setRecoveryActionError(null)
  }

  const resolveConfirm = async (): Promise<void> => {
    if (confirmIntent === null || leaving) {
      return
    }
    const intent = confirmIntent
    setLeaving(true)
    setConfirmIntent(null)
    await cancelActiveSession()
    setLeaving(false)
    if (intent === 'library') {
      callbacksRef.current.onBack()
      return
    }
    resetToInput()
  }

  const backFromFailed = async (): Promise<void> => {
    if (leaving) {
      return
    }
    setLeaving(true)
    await cancelActiveSession()
    setLeaving(false)
    callbacksRef.current.onBack()
  }

  const requestBack = (): void => {
    if (starting || leaving) {
      return
    }
    if (screen === 'generating') {
      setConfirmIntent('library')
      return
    }
    if (screen === 'failed') {
      void backFromFailed()
      return
    }
    callbacksRef.current.onBack()
  }

  const retryFromFailure = async (): Promise<void> => {
    const active = activeRef.current
    const currentFailure = failure
    if (active === null || currentFailure === null || retrying || leaving) {
      return
    }
    setRetrying(true)
    setFailureActionError(null)
    // 重试开启新的一次运行：本地计时与后端的本次运行起点同步重置。
    const startedAt = Date.now()
    setRunStartedAt(startedAt)
    setNowMs(startedAt)
    try {
      await call(() => window.storiette.retryGeneration({ generationId: active.id }))
      if (currentFailure.stage === 'illustration') {
        setPhase('illustrating')
      } else {
        setPhase('generating')
        resetSlotState()
      }
      setFailure(null)
      setScreen('generating')
    } catch (error) {
      setFailureActionError(messageFromError(error))
    } finally {
      setRetrying(false)
    }
  }

  const editInspiration = async (): Promise<void> => {
    if (editing || leaving) {
      return
    }
    const active = activeRef.current
    setEditing(true)
    await cancelActiveSession()
    if (active !== null && active.source === 'started') {
      setAgeBand(active.ageBand)
      setLastMode(active.mode)
      setInspiration(active.mode === 'inspiration' ? active.inspiration : '')
    }
    setScreen('input')
    setPhase('generating')
    setRunStartedAt(null)
    setFailure(null)
    setFailureActionError(null)
    setStartError(null)
    setPreview(null)
    setEditing(false)
  }

  const goSettingsFromFailure = async (): Promise<void> => {
    if (leaving) {
      return
    }
    setLeaving(true)
    await cancelActiveSession()
    setLeaving(false)
    callbacksRef.current.onOpenSettings()
  }

  const runSlotCommand = async (sceneIndex: number, command: 'retry' | 'skip'): Promise<void> => {
    const active = activeRef.current
    if (active === null || slotBusy.has(sceneIndex)) {
      return
    }
    setSlotBusy((current) => new Set(current).add(sceneIndex))
    setSlotErrors((current) => {
      const next = { ...current }
      delete next[sceneIndex]
      return next
    })
    try {
      if (command === 'retry') {
        await call(() =>
          window.storiette.retryIllustration({ generationId: active.id, sceneIndex }),
        )
      } else {
        await call(() => window.storiette.skipIllustration({ generationId: active.id, sceneIndex }))
      }
    } catch (error) {
      setSlotErrors((current) => ({ ...current, [sceneIndex]: messageFromError(error) }))
    } finally {
      setSlotBusy((current) => {
        const next = new Set(current)
        next.delete(sceneIndex)
        return next
      })
    }
  }

  const regenerate = (): void => {
    const current = preview
    if (current === null || starting) {
      return
    }
    // 优先复用本次生成输入快照（含方向）；恢复的会话没有快照时退回成品元数据。
    const detail = current.detail
    const base: GenerateInput | null =
      current.input !== null
        ? { ...current.input, regenerate: true }
        : detail === null
          ? null
          : regenerateInputFromDetail(detail)
    if (base === null) {
      return
    }
    const text = base.mode === 'inspiration' ? (base.inspiration ?? '').trim() : ''
    void startGeneration(base, text)
  }

  const openPrint = async (): Promise<void> => {
    const storyId = preview?.summary.id
    if (storyId === undefined || printLoading) {
      return
    }
    setPrintLoading(true)
    setPrintNotice(null)
    try {
      const defaultPinyin = pinyinVisibleRef.current
      const document = await call(() =>
        window.storiette.buildPrintDocument({ storyId, includePinyin: defaultPinyin }),
      )
      setPrintSession({ document, pinyinDefault: defaultPinyin })
    } catch (error) {
      setPrintNotice(`打印稿准备失败：${messageFromError(error)}`)
    } finally {
      setPrintLoading(false)
    }
  }

  const closePrint = (outcome?: PrintOutcome): void => {
    setPrintSession(null)
    if (outcome === undefined) {
      return
    }
    if (outcome.status === 'failed') {
      setPrintNotice(`打印未完成：${safeServiceMessage(outcome.error.message)}`)
      return
    }
    if (outcome.status === 'done' && outcome.filePath !== undefined) {
      setPrintNotice('PDF 已导出。')
    }
  }

  return (
    <section data-testid="studio-view" className="min-h-screen bg-paper">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-7 py-4">
        <button
          type="button"
          data-testid="studio-back"
          onClick={requestBack}
          disabled={starting || leaving}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          ← 返回书架
        </button>
        <span className="font-story text-sm tracking-[0.08em] text-muted">小故事工坊</span>
      </header>

      <main className="mx-auto w-full max-w-[880px] px-7 pb-20 pt-2">
        {screen === 'input' ? (
          <InputScreen
            ageBand={ageBand}
            inspiration={inspiration}
            starting={starting}
            lastMode={lastMode}
            settingsNotice={settingsNotice}
            startError={startError}
            recovery={recovery}
            recoveryChecking={recoveryQuery === 'loading'}
            recoveryNotice={recoveryNotice}
            recoveryActionError={recoveryActionError}
            recoveryBusy={recoveryBusy}
            creationDisabled={
              !canStartCreation({
                query: recoveryQuery,
                hasUnfinishedSession: recovery !== null,
              })
            }
            onResumeRecovery={resumeRecovery}
            onRetryRecovery={() => void retryRecovery()}
            onCancelRecovery={() => void cancelRecovery()}
            onRetryRecoveryQuery={() => void queryActiveGeneration()}
            onAgeBandChange={changeAgeBand}
            onInspirationChange={setInspiration}
            preferredTags={preferredTags}
            onTogglePreferredTag={toggleDirection}
            onClearPreferredTags={clearDirection}
            protagonistType={protagonistType}
            onProtagonistTypeChange={setProtagonistType}
            onCreateFromInspiration={createFromInspiration}
            onCreateSurprise={createSurprise}
            onOpenSettings={() => callbacksRef.current.onOpenSettings()}
          />
        ) : null}

        {screen === 'generating' && activeRef.current !== null ? (
          <GeneratingScreen
            active={activeRef.current}
            phase={phase}
            slots={slots}
            slotBusy={slotBusy}
            slotErrors={slotErrors}
            leaving={leaving}
            runStartedAt={runStartedAt}
            nowMs={nowMs}
            onCancel={() => setConfirmIntent('input')}
            onRetrySlot={(sceneIndex) => void runSlotCommand(sceneIndex, 'retry')}
            onSkipSlot={(sceneIndex) => void runSlotCommand(sceneIndex, 'skip')}
          />
        ) : null}

        {screen === 'preview' && preview !== null ? (
          <PreviewScreen
            preview={preview}
            starting={starting}
            printLoading={printLoading}
            printNotice={printNotice}
            startError={startError}
            onOpenStory={() => callbacksRef.current.onOpenStory(preview.summary.id)}
            onPrint={() => void openPrint()}
            onRegenerate={regenerate}
            onBackToInput={resetToInput}
            onReloadDetail={() => {
              setPreview((current) =>
                current === null ? current : { ...current, detail: null, detailError: null },
              )
              void loadPreviewDetail(preview.summary.id)
            }}
            onOpenSettings={() => callbacksRef.current.onOpenSettings()}
          />
        ) : null}

        {screen === 'failed' && failure !== null ? (
          <FailedScreen
            failure={failure}
            actionError={failureActionError}
            retrying={retrying}
            editing={editing}
            leaving={leaving}
            onRetry={() => void retryFromFailure()}
            onEditInspiration={() => void editInspiration()}
            onOpenSettings={() => void goSettingsFromFailure()}
          />
        ) : null}
      </main>

      {confirmIntent !== null ? (
        <ConfirmDialog
          title={confirmIntent === 'library' ? '离开创作台？' : '取消本次创作？'}
          cancelLabel="继续创作"
          confirmLabel={
            leaving ? '正在取消…' : confirmIntent === 'library' ? '离开并取消' : '取消本次创作'
          }
          busy={leaving}
          testId="leave-confirm"
          cancelTestId="confirm-cancel"
          confirmTestId="confirm-leave"
          onCancel={() => setConfirmIntent(null)}
          onConfirm={() => void resolveConfirm()}
        >
          <p>进行中的生成会被取消，已生成一半的内容不会保存。</p>
        </ConfirmDialog>
      ) : null}

      {printSession !== null ? (
        <PrintDialog
          document={printSession.document}
          readerPinyinVisible={printSession.pinyinDefault}
          onClose={closePrint}
        />
      ) : null}
    </section>
  )
}

interface InputScreenProps {
  ageBand: AgeBand
  inspiration: string
  starting: boolean
  lastMode: GenerationMode | null
  settingsNotice: string | null
  startError: StartErrorView | null
  recovery: ActiveGenerationView | null
  recoveryChecking: boolean
  recoveryNotice: string | null
  recoveryActionError: string | null
  recoveryBusy: boolean
  creationDisabled: boolean
  onResumeRecovery(): void
  onRetryRecovery(): void
  onCancelRecovery(): void
  onRetryRecoveryQuery(): void
  onAgeBandChange(band: AgeBand): void
  onInspirationChange(value: string): void
  preferredTags: readonly ThemeTagName[]
  onTogglePreferredTag(tag: ThemeTagName): void
  onClearPreferredTags(): void
  protagonistType: ProtagonistType
  onProtagonistTypeChange(type: ProtagonistType): void
  onCreateFromInspiration(): void
  onCreateSurprise(): void
  onOpenSettings(): void
}

function InputScreen(props: InputScreenProps) {
  const length = inspirationLength(props.inspiration)
  const overLimit = length > INSPIRATION_MAX_CHARS
  const canCreate = canCreateFromInspiration(props.inspiration)

  return (
    <div
      data-testid="studio-input"
      className="rounded-2xl border border-line bg-card px-6 py-6 shadow-sm"
    >
      <h1 className="font-story text-xl text-ink">写一篇新故事</h1>
      <p className="mt-1 text-sm text-muted">
        先选年龄带，再给一个灵感；留空就走随机惊喜，由种子池挑角色、场景和物件。
      </p>

      {props.recovery !== null ? (
        <RecoveryBanner
          view={props.recovery}
          busy={props.recoveryBusy}
          error={props.recoveryActionError}
          onResume={props.onResumeRecovery}
          onRetry={props.onRetryRecovery}
          onCancel={props.onCancelRecovery}
        />
      ) : null}

      {props.recoveryChecking && props.recovery === null ? (
        <p role="status" data-testid="recovery-checking" className="mt-3 text-xs text-muted">
          正在确认上次的创作…
        </p>
      ) : null}

      {props.recoveryNotice !== null ? (
        <div role="status" data-testid="recovery-notice" className={`mt-3 ${WARNING_BOX}`}>
          <p>{props.recoveryNotice}</p>
          <button
            type="button"
            data-testid="recovery-query-retry"
            onClick={props.onRetryRecoveryQuery}
            className={`mt-2 ${SMALL_BUTTON}`}
          >
            {RECOVERY_QUERY_RETRY_LABEL}
          </button>
        </div>
      ) : null}

      <fieldset className="mt-5">
        <legend className="text-xs font-medium text-muted">年龄带</legend>
        <div
          role="group"
          aria-label="年龄带"
          className="mt-2 inline-flex rounded-full border border-line bg-paper p-1"
        >
          {AGE_BAND_OPTIONS.map((option) => {
            const selected = props.ageBand === option.value
            return (
              <button
                key={option.value}
                type="button"
                data-testid="age-band"
                data-band={option.value}
                aria-pressed={selected}
                disabled={props.starting}
                onClick={() => props.onAgeBandChange(option.value)}
                className={`rounded-full px-4 py-1.5 text-sm transition-colors disabled:cursor-not-allowed ${
                  selected ? 'bg-ink text-white' : 'text-muted hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </fieldset>

      <label htmlFor="studio-inspiration" className="mt-5 block">
        <span className="text-xs font-medium text-muted">灵感（可选，最多 100 字）</span>
        <textarea
          id="studio-inspiration"
          data-testid="inspiration-input"
          value={props.inspiration}
          rows={4}
          disabled={props.starting}
          onChange={(event) => props.onInspirationChange(event.currentTarget.value)}
          placeholder="例：一只怕黑的小狐狸；或一个关于友谊的主题词…"
          className="mt-2 w-full resize-none rounded-xl border border-line bg-paper px-3.5 py-3 text-sm leading-6 text-ink outline-none transition-colors placeholder:text-muted/70 focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        />
      </label>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          data-testid="inspiration-count"
          className={overLimit ? 'font-medium text-[#8a4b24]' : 'text-muted'}
        >
          {length} / {INSPIRATION_MAX_CHARS}
        </span>
        {overLimit ? (
          <span className="text-[#8a4b24]">灵感最多 100 字，请删减后再创作。</span>
        ) : null}
      </div>

      {props.settingsNotice !== null ? (
        <p role="status" className="mt-3 text-xs text-muted">
          {props.settingsNotice}
        </p>
      ) : null}

      {props.startError !== null ? (
        <StartErrorBanner error={props.startError} onOpenSettings={props.onOpenSettings} />
      ) : null}

      {props.lastMode !== null && !props.startError ? (
        <p className="mt-3 text-xs text-muted">
          {props.lastMode === 'surprise'
            ? '上次用了随机惊喜：可以直接再来一次，或写下新的灵感。'
            : '上次的灵感已为你保留，可修改后重新创作。'}
        </p>
      ) : null}

      <details
        data-testid="preferred-tags"
        className="mt-4 rounded-xl border border-line bg-paper px-4 py-3"
      >
        <summary
          data-testid="preferred-tags-summary"
          className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs text-muted"
        >
          <span className="font-medium text-ink">给随机惊喜一点方向（可选）</span>
          <span data-testid="preferred-tag-count" className="tabular-nums">
            {preferredTagsCountLabel(props.preferredTags)}
          </span>
        </summary>
        <p className="mt-2 text-[11px] leading-5 text-muted">
          主标签从所选里抽；其余所选作为「倾向主题」软提示，不强制。只影响随机惊喜。
        </p>
        {MOTIF_CLUSTERS.map((cluster) => (
          <fieldset key={cluster.name} className="mt-3">
            <legend className="text-[11px] font-medium text-muted">{cluster.name}</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {cluster.tags.map((tag) => {
                const selected = props.preferredTags.includes(tag)
                const full = props.preferredTags.length >= MAX_PREFERRED_TAGS && !selected
                return (
                  <button
                    key={tag}
                    type="button"
                    data-testid="preferred-tag"
                    data-tag={tag}
                    aria-pressed={selected}
                    disabled={full || props.starting}
                    onClick={() => props.onTogglePreferredTag(tag)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      selected
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-line text-muted hover:border-ink hover:text-ink'
                    }`}
                  >
                    {tag}
                  </button>
                )
              })}
            </div>
          </fieldset>
        ))}
        {props.preferredTags.length > 0 ? (
          <button
            type="button"
            data-testid="preferred-tags-clear"
            disabled={props.starting}
            onClick={props.onClearPreferredTags}
            className={`mt-3 ${SMALL_BUTTON}`}
          >
            清除方向
          </button>
        ) : null}
      </details>

      <fieldset className="mt-3 rounded-xl border border-line bg-paper px-4 py-3">
        <legend className="text-xs font-medium text-muted">随机惊喜的主角</legend>
        <div
          role="group"
          aria-label="主角类型"
          className="mt-2 inline-flex rounded-full border border-line bg-paper p-1"
        >
          {PROTAGONIST_TYPE_OPTIONS.map((option) => {
            const selected = props.protagonistType === option.value
            return (
              <button
                key={option.value}
                type="button"
                data-testid="protagonist-type"
                data-type={option.value}
                aria-pressed={selected}
                disabled={props.starting}
                onClick={() => props.onProtagonistTypeChange(option.value)}
                className={`rounded-full px-4 py-1.5 text-sm transition-colors disabled:cursor-not-allowed ${
                  selected ? 'bg-ink text-white' : 'text-muted hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] leading-5 text-muted">
          默认不限。人类只从 16 个人类角色里抽，动物只从 24 个动物角色里抽；只影响随机惊喜。
        </p>
      </fieldset>

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          data-testid="inspiration-create"
          disabled={!canCreate || props.starting || props.creationDisabled}
          onClick={props.onCreateFromInspiration}
          className={PRIMARY_BUTTON}
        >
          用这个灵感创作
        </button>
        <button
          type="button"
          data-testid="surprise-create"
          disabled={props.starting || props.creationDisabled}
          onClick={props.onCreateSurprise}
          className={SECONDARY_BUTTON}
        >
          随机惊喜
        </button>
      </div>
    </div>
  )
}

function RecoveryBanner({
  view,
  busy,
  error,
  onResume,
  onRetry,
  onCancel,
}: {
  view: ActiveGenerationView
  busy: boolean
  error: string | null
  onResume(): void
  onRetry(): void
  onCancel(): void
}) {
  const banner = recoveryBanner(view)
  return (
    <div
      role="status"
      data-testid="recovery-banner"
      data-kind={banner.kind}
      className={`mt-4 ${WARNING_BOX}`}
    >
      <p data-testid="recovery-title" className="font-medium">
        {banner.title}
      </p>
      <p data-testid="recovery-detail" className="mt-1 text-xs">
        {banner.detail}
      </p>
      {error !== null ? (
        <p role="alert" data-testid="recovery-error" className="mt-1 text-xs">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="recovery-primary"
          disabled={busy}
          onClick={banner.kind === 'running' ? onResume : onRetry}
          className={SMALL_BUTTON}
        >
          {banner.primaryLabel}
        </button>
        <button
          type="button"
          data-testid="recovery-cancel"
          disabled={busy}
          onClick={onCancel}
          className={SMALL_BUTTON}
        >
          {banner.cancelLabel}
        </button>
      </div>
    </div>
  )
}

function StartErrorBanner({
  error,
  onOpenSettings,
}: {
  error: StartErrorView
  onOpenSettings(): void
}) {
  return (
    <div role="alert" data-testid="studio-generate-error" className={`mt-4 ${WARNING_BOX}`}>
      <p>{error.message}</p>
      {error.missing.length > 0 ? (
        <p data-testid="missing-settings" className="mt-1 text-xs">
          还缺：{error.missing.join('、')}
        </p>
      ) : null}
      {error.showSettings ? (
        <button
          type="button"
          data-testid="studio-missing-settings"
          onClick={onOpenSettings}
          className="mt-3 rounded-full border border-[#b08a6a] px-3 py-1 text-xs text-[#7c4a2d] transition-colors hover:bg-[#efdfce]"
        >
          前往设置
        </button>
      ) : null}
    </div>
  )
}

interface GeneratingScreenProps {
  active: ActiveGeneration
  phase: GenerationPhase
  slots: readonly IllustrationSlot[]
  slotBusy: ReadonlySet<number>
  slotErrors: Readonly<Record<number, string>>
  leaving: boolean
  runStartedAt: number | null
  nowMs: number
  onCancel(): void
  onRetrySlot(sceneIndex: number): void
  onSkipSlot(sceneIndex: number): void
}

/** `rewriting` 归在「自检」步内，不另立顶层阶段（spec §3）。 */
const PROGRESS_STEPS: readonly { phases: readonly GenerationPhase[]; label: string }[] = [
  { phases: ['generating'], label: '创作' },
  { phases: ['validating', 'rewriting'], label: '自检' },
  { phases: ['illustrating'], label: '插图' },
]

function progressStepIndex(phase: GenerationPhase): number {
  const index = PROGRESS_STEPS.findIndex((step) => step.phases.includes(phase))
  return index === -1 ? 0 : index
}

function GeneratingScreen(props: GeneratingScreenProps) {
  const { active, phase, slots } = props
  const currentStep = progressStepIndex(phase)
  const elapsedMs = props.runStartedAt === null ? 0 : Math.max(0, props.nowMs - props.runStartedAt)
  const progress = illustrationProgress(slots)

  return (
    <div
      data-testid="studio-generating"
      className="rounded-2xl border border-line bg-card px-6 py-6 shadow-sm"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-accent"
        />
        <h1 data-testid="studio-phase" aria-live="polite" className="font-story text-xl text-ink">
          {phaseLabel(phase)}
        </h1>
      </div>
      <p data-testid="studio-summary" className="mt-2 text-sm text-muted">
        {generationSummaryText(active.source === 'recovered' ? { recovered: true } : active)}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span data-testid="studio-waiting">{waitObjectLabel(phase)}</span>
        <span data-testid="studio-elapsed" className="tabular-nums">
          已用时 {formatElapsed(elapsedMs)}
        </span>
      </p>
      {isSlowTextWait(phase, elapsedMs) ? (
        <p role="status" data-testid="slow-text-note" className={`mt-3 ${WARNING_BOX}`}>
          {SLOW_TEXT_WAIT_MESSAGE}
        </p>
      ) : null}
      <ol
        aria-hidden="true"
        className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-muted"
      >
        {PROGRESS_STEPS.map((step, index) => {
          const state =
            index < currentStep ? 'done' : index === currentStep ? 'current' : 'upcoming'
          return (
            <li
              key={step.label}
              data-step-state={state}
              className={`rounded-full border px-2.5 py-0.5 ${
                state === 'current'
                  ? 'border-accent bg-accent/10 text-accent'
                  : state === 'done'
                    ? 'border-line text-ink'
                    : 'border-line/60 text-muted'
              }`}
            >
              {state === 'done' ? '✓ ' : ''}
              {step.label}
            </li>
          )
        })}
      </ol>
      <p className="mt-1 text-xs text-muted">
        通常需要几十秒到一两分钟；插图为并行生成，单张失败可以先重试。
      </p>

      {phase === 'illustrating' ? (
        <section className="mt-5" aria-label="插图场景">
          <h2 className="text-xs font-medium text-muted">插图场景</h2>
          {slots.length === 0 ? (
            <p data-testid="studio-slots-preparing" className="mt-2 text-sm text-muted">
              准备中…
            </p>
          ) : (
            <>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <span data-testid="slot-progress" className="tabular-nums">
                  {illustrationProgressText(slots)}
                </span>
                {progress.skipped > 0 ? (
                  <span data-testid="slot-skipped">已跳过 {progress.skipped} 张</span>
                ) : null}
              </p>
              <div className="illustration-slots mt-2">
                {slots.map((slot) => (
                  <SlotCard
                    key={slot.sceneIndex}
                    slot={slot}
                    now={props.nowMs}
                    busy={props.slotBusy.has(slot.sceneIndex)}
                    error={props.slotErrors[slot.sceneIndex]}
                    canSkip={canSkipIllustration(slots, slot.sceneIndex)}
                    onRetry={() => props.onRetrySlot(slot.sceneIndex)}
                    onSkip={() => props.onSkipSlot(slot.sceneIndex)}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          data-testid="studio-cancel"
          onClick={props.onCancel}
          disabled={props.leaving}
          className={SECONDARY_BUTTON}
        >
          取消本次创作
        </button>
      </div>
    </div>
  )
}

const SLOT_TONES: Record<IllustrationStatus, string> = {
  pending: 'text-muted',
  generating: 'text-accent',
  ready: 'text-accent',
  failed: 'text-[#8a4b24]',
  skipped: 'text-muted',
}

function SlotCard({
  slot,
  now,
  busy,
  error,
  canSkip,
  onRetry,
  onSkip,
}: {
  slot: IllustrationSlot
  now: number
  busy: boolean
  error?: string
  canSkip: boolean
  onRetry(): void
  onSkip(): void
}) {
  const elapsed = slotElapsedMs(slot, now)

  return (
    <article
      data-testid="illustration-slot"
      data-scene={slot.sceneIndex}
      data-status={slot.status}
      data-attempt={slot.attempt}
      className="rounded-xl border border-line bg-paper px-3 py-3"
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-ink">插图 {slot.sceneIndex + 1}</span>
        <span className={SLOT_TONES[slot.status]}>{SLOT_STATUS_LABELS[slot.status]}</span>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums text-muted">
        <span>第 {slot.attempt} 次</span>
        {elapsed !== null ? (
          <span data-testid="slot-elapsed">
            {slot.status === 'generating' ? '已用' : '本次用时'} {formatElapsed(elapsed)}
          </span>
        ) : null}
      </p>
      {slot.status === 'failed' && slot.message !== undefined ? (
        <p data-testid="slot-message" className="mt-1.5 text-xs text-[#8a4b24]">
          {safeServiceMessage(slot.message)}
        </p>
      ) : null}
      {error !== undefined ? (
        <p role="alert" className="mt-1.5 text-xs text-[#8a4b24]">
          {error}
        </p>
      ) : null}
      {slot.status === 'failed' ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="slot-retry"
            data-scene={slot.sceneIndex}
            disabled={busy}
            onClick={onRetry}
            className={SMALL_BUTTON}
          >
            重试
          </button>
          {canSkip ? (
            <button
              type="button"
              data-testid="slot-skip"
              data-scene={slot.sceneIndex}
              disabled={busy}
              onClick={onSkip}
              className={SMALL_BUTTON}
            >
              跳过
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

interface PreviewScreenProps {
  preview: PreviewView
  starting: boolean
  printLoading: boolean
  printNotice: string | null
  startError: StartErrorView | null
  onOpenStory(): void
  onPrint(): void
  onRegenerate(): void
  onBackToInput(): void
  onReloadDetail(): void
  onOpenSettings(): void
}

function PreviewScreen(props: PreviewScreenProps) {
  const { preview } = props
  const skippedNote = skippedSlotsNote(preview.skipped)
  const detail = preview.detail

  return (
    <div data-testid="studio-preview" className="space-y-4">
      <div
        data-testid="preview-auto-saved"
        className="rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-ink"
      >
        <span className="font-medium">已自动入库</span>
        <span className="text-muted"> · 这篇故事已经放进书架，可以随时回去再读。</span>
      </div>

      {preview.detailError !== null ? (
        <div role="alert" className={`${WARNING_BOX} space-y-3`}>
          <p data-testid="preview-load-error">成品读取失败：{preview.detailError}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="preview-reload"
              onClick={props.onReloadDetail}
              className={SMALL_BUTTON}
            >
              重新载入
            </button>
            <button
              type="button"
              data-testid="open-reader"
              onClick={props.onOpenStory}
              className={SMALL_BUTTON}
            >
              去阅读
            </button>
            <button
              type="button"
              data-testid="back-to-input"
              onClick={props.onBackToInput}
              className={SMALL_BUTTON}
            >
              返回创作台
            </button>
          </div>
        </div>
      ) : detail === null ? (
        <div
          data-testid="studio-preview-loading"
          className="rounded-2xl border border-line bg-card px-6 py-10 text-center text-sm text-muted"
        >
          正在载入成品…
        </div>
      ) : (
        <div className="preview-columns">
          <article className="rounded-2xl border border-line bg-card px-6 py-5 shadow-sm">
            <h1 data-testid="story-title" className="font-story text-2xl text-ink">
              {detail.title}
            </h1>
            <p data-testid="story-meta" className="mt-1.5 text-xs text-muted">
              {previewMetaText(detail)}
            </p>
            {skippedNote !== null ? (
              <p data-testid="skipped-note" className="mt-2 text-xs text-[#7c4a2d]">
                {skippedNote}
              </p>
            ) : null}
            <div className="mt-4 space-y-3">{renderPreviewBody(detail)}</div>
          </article>

          <aside className="rounded-2xl border border-line bg-card px-5 py-5 shadow-sm">
            <h2 className="font-story text-base text-ink">接下来可以</h2>
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                data-testid="open-reader"
                onClick={props.onOpenStory}
                className={PRIMARY_BUTTON}
              >
                去阅读
              </button>
              <button
                type="button"
                data-testid="open-print"
                onClick={props.onPrint}
                disabled={props.printLoading}
                className={SECONDARY_BUTTON}
              >
                {props.printLoading ? '正在准备打印…' : '打印'}
              </button>
              <button
                type="button"
                data-testid="regenerate"
                onClick={props.onRegenerate}
                disabled={props.starting}
                className={SECONDARY_BUTTON}
              >
                {props.starting ? '正在换一篇…' : '换一篇'}
              </button>
              <button
                type="button"
                data-testid="back-to-input"
                onClick={props.onBackToInput}
                className={GHOST_BUTTON}
              >
                再写一篇
              </button>
            </div>
            <p className="mt-3 text-[11px] leading-5 text-muted">
              换一篇会保留这篇故事，并沿用相同的年龄带、模式、主题方向与主角类型（若有）。
            </p>
            {props.printNotice !== null ? (
              <p role="status" className="mt-3 text-xs text-muted">
                {props.printNotice}
              </p>
            ) : null}
            {props.startError !== null ? (
              <StartErrorBanner error={props.startError} onOpenSettings={props.onOpenSettings} />
            ) : null}
          </aside>
        </div>
      )}
    </div>
  )
}

function groupImagesByAnchor(images: readonly StoryImage[]): Map<number, StoryImage[]> {
  const grouped = new Map<number, StoryImage[]>()
  for (const image of images) {
    const bucket = grouped.get(image.afterParagraph) ?? []
    bucket.push(image)
    grouped.set(image.afterParagraph, bucket)
  }
  for (const bucket of grouped.values()) {
    bucket.sort((left, right) => left.sceneIndex - right.sceneIndex)
  }
  return grouped
}

function renderPreviewBody(detail: StoryDetail) {
  const grouped = groupImagesByAnchor(detail.images)
  const rendered = new Set<number>()

  return (
    <>
      {detail.paragraphs.map((text, index) => (
        <Fragment key={`paragraph-${index}`}>
          <p data-testid="story-paragraph" className="font-story text-[15px] leading-7 text-ink">
            {text}
          </p>
          {(grouped.get(index + 1) ?? []).map((image) => {
            rendered.add(image.sceneIndex)
            return (
              <img
                key={`image-${image.sceneIndex}`}
                data-testid="story-image"
                data-scene={image.sceneIndex}
                src={image.url}
                alt={`插图 ${image.sceneIndex + 1}`}
                className="aspect-[4/3] w-full rounded-lg object-cover"
              />
            )
          })}
        </Fragment>
      ))}
      {detail.images
        .filter((image) => !rendered.has(image.sceneIndex))
        .map((image) => (
          <img
            key={`loose-image-${image.sceneIndex}`}
            data-testid="story-image"
            data-scene={image.sceneIndex}
            src={image.url}
            alt={`插图 ${image.sceneIndex + 1}`}
            className="aspect-[4/3] w-full rounded-lg object-cover"
          />
        ))}
    </>
  )
}

interface FailedScreenProps {
  failure: FailureView
  actionError: string | null
  retrying: boolean
  editing: boolean
  leaving: boolean
  onRetry(): void
  onEditInspiration(): void
  onOpenSettings(): void
}

function FailedScreen(props: FailedScreenProps) {
  const { failure } = props
  const busy = props.retrying || props.editing || props.leaving

  return (
    <div
      data-testid="studio-failed"
      className="rounded-2xl border border-line bg-card px-6 py-6 shadow-sm"
    >
      <h1 className="font-story text-xl text-ink">生成失败</h1>
      <p className="mt-2 text-sm text-muted">
        失败发生在
        <span data-testid="failure-stage" className="mx-1 font-medium text-ink">
          {failureStageLabel(failure.stage)}
        </span>
        阶段。
      </p>
      <p className="mt-1 text-xs text-muted">
        原因：
        <span data-testid="failure-reason" className="font-medium text-ink">
          {failureReasonLabel(failure.reason)}
        </span>
        <span aria-hidden="true"> · </span>
        本次用时
        <span data-testid="failure-elapsed" className="ml-1 tabular-nums">
          {formatElapsed(failure.elapsedMs)}
        </span>
      </p>
      <p role="alert" data-testid="failure-message" className={`mt-3 ${WARNING_BOX}`}>
        {failure.message}
      </p>
      {failure.missing.length > 0 ? (
        <p data-testid="failure-missing" className="mt-2 text-xs text-muted">
          缺少配置：{failure.missing.join('、')}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-muted">
        失败的故事不会写入书架；可以重试，或修改灵感后重新创作。
      </p>
      {props.actionError !== null ? (
        <p role="alert" className="mt-2 text-xs text-[#8a4b24]">
          {props.actionError}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          data-testid="retry-generation"
          onClick={props.onRetry}
          disabled={busy}
          className={PRIMARY_BUTTON}
        >
          {props.retrying ? '正在重试…' : '重试'}
        </button>
        <button
          type="button"
          data-testid="edit-inspiration"
          onClick={props.onEditInspiration}
          disabled={busy}
          className={SECONDARY_BUTTON}
        >
          {props.editing ? '正在准备…' : '修改灵感'}
        </button>
        <button
          type="button"
          data-testid="failed-settings"
          onClick={props.onOpenSettings}
          disabled={busy}
          className={SECONDARY_BUTTON}
        >
          前往设置
        </button>
      </div>
    </div>
  )
}
