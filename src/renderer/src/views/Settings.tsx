import { useEffect, useState } from 'react'
import type {
  ImageTestInput,
  SecretKeyView,
  SettingsView,
  TestResult,
  TextTestInput,
} from '@core/contracts'
import { IpcCallError, call } from '../lib/ipc'
import {
  archiveErrorText,
  assembleSettingsPatch,
  describeMissingSettings,
  draftFromView,
  hasDraftErrors,
  keyHintText,
  resolveKeyDraft,
  safeErrorMessage,
  settingsWarnings,
  summarizeExport,
  summarizeImport,
  validateSettingsDraft,
  type SettingsDraft,
  type SettingsDraftErrors,
} from './settings-state'

/**
 * 设置视图（spec §7.5、30 号票）。
 *
 * 草稿与已保存值分离：输入框只填 Base URL / 模型名，API Key 三态（未改动 /
 * 新值 / 清除）由输入框与显式清除按钮推导；保存才写库。测试连接用当前
 * 草稿值，不写库、不建会话；图片测试先过应用内花费确认层。
 *
 * 密钥只写不读（ADR-0002）：界面只显示后端 `hint`，任何路径都不回显明文
 * 或 `enc:v1:` 密文；错误展示统一经 `safeErrorMessage` 过滤。
 *
 * 稳定接缝：`onBack` 返回书架；`onLibraryChanged` 在导入成功后通知 App
 * bump `libraryVersion`（DT13），本视图不直接操作书架 state。
 */
export interface SettingsProps {
  onBack(): void
  onLibraryChanged(): void
}

type TestStatus =
  | { kind: 'idle' }
  | { kind: 'success'; text: string }
  | { kind: 'missing'; text: string }
  | { kind: 'failure'; text: string }

const IDLE_TEST: TestStatus = { kind: 'idle' }
const UNTESTED_TEXT = '未测试'

interface SaveStatus {
  tone: 'success' | 'error'
  text: string
}

interface ArchiveStatus {
  tone: 'success' | 'error'
  title: string
  lines: string[]
  warnings: string[]
}

type ArchiveOperation = 'export' | 'import'

export function Settings(props: SettingsProps) {
  const { onBack, onLibraryChanged } = props

  const [view, setView] = useState<SettingsView | null>(null)
  const [draft, setDraft] = useState<SettingsDraft | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [textKeyInput, setTextKeyInput] = useState('')
  const [textKeyClearing, setTextKeyClearing] = useState(false)
  const [imageKeyInput, setImageKeyInput] = useState('')
  const [imageKeyClearing, setImageKeyClearing] = useState(false)

  const [fieldErrors, setFieldErrors] = useState<SettingsDraftErrors>({})
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus | null>(null)

  const [textTesting, setTextTesting] = useState(false)
  const [textTest, setTextTest] = useState<TestStatus>(IDLE_TEST)
  const [imageTesting, setImageTesting] = useState(false)
  const [imageTest, setImageTest] = useState<TestStatus>(IDLE_TEST)
  const [imageConfirmOpen, setImageConfirmOpen] = useState(false)

  const [archiveBusy, setArchiveBusy] = useState<ArchiveOperation | null>(null)
  const [archiveStatus, setArchiveStatus] = useState<ArchiveStatus | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoadError(null)
    call(() => window.storiette.getSettings())
      .then((loaded) => {
        if (cancelled) {
          return
        }
        setView(loaded)
        setDraft(draftFromView(loaded))
      })
      .catch((caught: unknown) => {
        if (cancelled) {
          return
        }
        const code = caught instanceof IpcCallError ? caught.code : null
        const fallback =
          code === 'E_DB' ? '故事库读写失败，请稍后重试。' : '设置读取失败，请稍后重试。'
        setLoadError(safeErrorMessage(caught instanceof Error ? caught.message : null, fallback))
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  // 「已保存」短提示自动消失；错误提示保留到下一次操作。
  useEffect(() => {
    if (saveStatus === null || saveStatus.tone !== 'success') {
      return
    }
    const timer = window.setTimeout(() => setSaveStatus(null), 2600)
    return () => window.clearTimeout(timer)
  }, [saveStatus])

  // 花费确认层：Esc 等同取消，且焦点默认落在「取消」上，避免回车直发。
  useEffect(() => {
    if (!imageConfirmOpen) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setImageConfirmOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [imageConfirmOpen])

  const effectiveDraft: SettingsDraft | null =
    draft === null
      ? null
      : {
          ...draft,
          textKey: resolveKeyDraft(textKeyInput, textKeyClearing),
          imageKey: resolveKeyDraft(imageKeyInput, imageKeyClearing),
        }

  const updateDraft = (fields: Partial<Pick<SettingsDraft, 'baseUrl' | 'model'>>): void => {
    setDraft((current) => (current === null ? current : { ...current, ...fields }))
  }

  const clearFieldError = (field: keyof SettingsDraftErrors): void => {
    setFieldErrors((current) => {
      if (current[field] === undefined) {
        return current
      }
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const applySettingsResult = (updated: SettingsView): void => {
    setView(updated)
    setDraft(draftFromView(updated))
    setTextKeyInput('')
    setTextKeyClearing(false)
    setImageKeyInput('')
    setImageKeyClearing(false)
    setFieldErrors({})
    setTextTest(IDLE_TEST)
    setImageTest(IDLE_TEST)
  }

  const handleSave = async (): Promise<void> => {
    if (effectiveDraft === null || saving) {
      return
    }
    const errors = validateSettingsDraft(effectiveDraft)
    setFieldErrors(errors)
    if (hasDraftErrors(errors)) {
      setSaveStatus(null)
      return
    }
    setSaving(true)
    setSaveStatus(null)
    try {
      const updated = await call(() =>
        window.storiette.updateSettings(assembleSettingsPatch(effectiveDraft)),
      )
      applySettingsResult(updated)
      setSaveStatus({ tone: 'success', text: '已保存' })
    } catch (caught) {
      const code = caught instanceof IpcCallError ? caught.code : null
      const fallback =
        code === 'E_INVALID_INPUT' ? '请检查填写内容后重试。' : '保存失败，请稍后重试。'
      setSaveStatus({
        tone: 'error',
        text: safeErrorMessage(caught instanceof Error ? caught.message : null, fallback),
      })
    } finally {
      setSaving(false)
    }
  }

  const toTestStatus = (result: TestResult, fallback: string): TestStatus =>
    result.ok
      ? { kind: 'success', text: `连接成功（延迟 ${result.latencyMs} ms）` }
      : { kind: 'failure', text: safeErrorMessage(result.message, fallback) }

  const toFailureStatus = (
    caught: unknown,
    missingFallback: string,
    failureFallback: string,
  ): TestStatus => {
    if (caught instanceof IpcCallError && caught.code === 'E_CONFIG_MISSING') {
      return {
        kind: 'missing',
        text:
          describeMissingSettings(caught.details) ??
          safeErrorMessage(caught.message, missingFallback),
      }
    }
    return {
      kind: 'failure',
      text: safeErrorMessage(caught instanceof Error ? caught.message : null, failureFallback),
    }
  }

  const handleTestText = async (): Promise<void> => {
    if (effectiveDraft === null || textTesting) {
      return
    }
    const input: TextTestInput = {}
    const baseUrl = effectiveDraft.baseUrl.trim()
    const model = effectiveDraft.model.trim()
    const apiKey = textKeyInput.trim()
    if (baseUrl.length > 0) {
      input.baseUrl = baseUrl
    }
    if (model.length > 0) {
      input.model = model
    }
    if (apiKey.length > 0) {
      input.apiKey = apiKey
    }
    setTextTesting(true)
    setTextTest(IDLE_TEST)
    try {
      const result = await call(() => window.storiette.testTextConnection(input))
      setTextTest(toTestStatus(result, '连接失败，请检查配置后重试。'))
    } catch (caught) {
      setTextTest(toFailureStatus(caught, '请先完成文本接口设置。', '连接失败，请稍后重试。'))
    } finally {
      setTextTesting(false)
    }
  }

  const handleConfirmImageTest = async (): Promise<void> => {
    if (imageTesting) {
      return
    }
    setImageConfirmOpen(false)
    const input: ImageTestInput = { acknowledgeCost: true }
    const apiKey = imageKeyInput.trim()
    if (apiKey.length > 0) {
      input.apiKey = apiKey
    }
    setImageTesting(true)
    setImageTest(IDLE_TEST)
    try {
      const result = await call(() => window.storiette.testImageConnection(input))
      setImageTest(toTestStatus(result, '图像测试失败，请稍后重试。'))
    } catch (caught) {
      setImageTest(toFailureStatus(caught, '请先填写百炼图像密钥。', '图像测试失败，请稍后重试。'))
    } finally {
      setImageTesting(false)
    }
  }

  const runArchive = async (operation: ArchiveOperation): Promise<void> => {
    if (archiveBusy !== null) {
      return
    }
    setArchiveBusy(operation)
    setArchiveStatus(null)
    try {
      if (operation === 'export') {
        const result = await call(() => window.storiette.exportLibrary())
        const feedback = summarizeExport(result)
        setArchiveStatus(
          feedback === null
            ? null
            : { tone: 'success', title: feedback.title, lines: feedback.lines, warnings: [] },
        )
      } else {
        const result = await call(() => window.storiette.importLibrary())
        const feedback = summarizeImport(result)
        if (feedback === null) {
          setArchiveStatus(null)
        } else {
          setArchiveStatus({
            tone: 'success',
            title: feedback.title,
            lines: [feedback.counts],
            warnings: feedback.warnings,
          })
          if (feedback.refreshLibrary) {
            onLibraryChanged()
          }
        }
      }
    } catch (caught) {
      const code = caught instanceof IpcCallError ? caught.code : null
      const fallback = archiveErrorText(code)
      setArchiveStatus({
        tone: 'error',
        title: operation === 'export' ? '导出失败' : '导入失败',
        lines: [safeErrorMessage(caught instanceof Error ? caught.message : null, fallback)],
        warnings: [],
      })
    } finally {
      setArchiveBusy(null)
    }
  }

  const warnings = view === null ? [] : settingsWarnings(view)

  return (
    <section data-testid="settings-view" className="min-h-screen bg-paper">
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between px-7 py-4">
        <button
          type="button"
          data-testid="settings-back"
          onClick={onBack}
          className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-muted transition-colors hover:border-ink hover:text-ink"
        >
          ← 返回书架
        </button>
        <span className="font-story text-sm tracking-[0.08em] text-muted">小故事工坊</span>
      </header>

      <main className="mx-auto w-full max-w-[720px] px-7 pb-20 pt-4">
        <h1 className="font-story text-2xl text-ink">设置</h1>

        {view !== null ? (
          <div className="mt-4 space-y-2" data-testid="settings-warnings">
            {warnings.map((warning) => (
              <p
                key={warning.id}
                role="alert"
                data-testid="settings-warning"
                data-warning={warning.id}
                className="rounded-lg border border-[#e7c96b] bg-[#fdf6dc] px-3.5 py-2.5 text-xs leading-relaxed text-[#7a5b10]"
              >
                {warning.text}
              </p>
            ))}
          </div>
        ) : null}

        {loadError !== null ? (
          <section
            role="alert"
            data-testid="settings-load-error"
            className="mt-6 rounded-2xl border border-line bg-card px-6 py-10 text-center"
          >
            <h2 className="text-base font-semibold text-ink">设置读取失败</h2>
            <p className="mt-1.5 text-sm text-muted">{loadError}</p>
            <button
              type="button"
              data-testid="settings-retry"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-5 rounded-full bg-ink px-5 py-2 text-sm text-white transition-opacity hover:opacity-85"
            >
              重试
            </button>
          </section>
        ) : view === null || effectiveDraft === null ? (
          <p data-testid="settings-loading" className="mt-6 text-sm text-muted">
            正在读取设置…
          </p>
        ) : (
          <>
            <form
              className="mt-5 space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                void handleSave()
              }}
            >
              <section
                data-testid="settings-text-section"
                className="rounded-2xl border border-line bg-card px-5 py-4"
              >
                <h2 className="font-story text-lg text-ink">文本接口</h2>
                <p className="mt-1 text-xs text-muted">
                  OpenAI 兼容接口，三项均由你填写，应用不预设服务商。
                </p>

                <div className="mt-4 space-y-3.5">
                  <div>
                    <label
                      htmlFor="settings-text-base-url"
                      className="mb-1 block text-xs text-muted"
                    >
                      Base URL
                    </label>
                    <input
                      id="settings-text-base-url"
                      data-testid="settings-text-base-url"
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      value={effectiveDraft.baseUrl}
                      placeholder="https://api.deepseek.com/v1"
                      aria-invalid={fieldErrors.baseUrl !== undefined}
                      aria-describedby={
                        fieldErrors.baseUrl === undefined
                          ? undefined
                          : 'settings-text-base-url-error'
                      }
                      onChange={(event) => {
                        updateDraft({ baseUrl: event.target.value })
                        clearFieldError('baseUrl')
                      }}
                      className={inputClass(fieldErrors.baseUrl !== undefined)}
                    />
                    <FieldError id="settings-text-base-url-error" message={fieldErrors.baseUrl} />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-text-api-key"
                      className="mb-1 block text-xs text-muted"
                    >
                      API Key
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="settings-text-api-key"
                        data-testid="settings-text-api-key"
                        type="password"
                        autoComplete="new-password"
                        spellCheck={false}
                        value={textKeyInput}
                        placeholder={keyHintText(view.text.key)}
                        aria-invalid={fieldErrors.textKey !== undefined}
                        aria-describedby={joinIds(
                          'settings-text-key-status',
                          fieldErrors.textKey === undefined ? null : 'settings-text-key-error',
                        )}
                        onChange={(event) => {
                          setTextKeyInput(event.target.value)
                          setTextKeyClearing(false)
                          clearFieldError('textKey')
                        }}
                        className={inputClass(fieldErrors.textKey !== undefined)}
                      />
                      <button
                        type="button"
                        data-testid="settings-text-key-clear"
                        aria-label="清除已保存的文本 API Key"
                        onClick={() => {
                          setTextKeyInput('')
                          setTextKeyClearing(true)
                          clearFieldError('textKey')
                        }}
                        disabled={
                          !view.text.key.configured && !textKeyClearing && textKeyInput.length === 0
                        }
                        className="shrink-0 rounded-lg border border-line px-3 text-xs text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        清除
                      </button>
                    </div>
                    <p
                      id="settings-text-key-status"
                      data-testid="settings-text-key-status"
                      className="mt-1 text-xs text-muted"
                    >
                      {keyStatusLine(view.text.key, textKeyInput, textKeyClearing)}
                    </p>
                    <FieldError id="settings-text-key-error" message={fieldErrors.textKey} />
                  </div>

                  <div>
                    <label htmlFor="settings-text-model" className="mb-1 block text-xs text-muted">
                      模型名
                    </label>
                    <input
                      id="settings-text-model"
                      data-testid="settings-text-model"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={effectiveDraft.model}
                      placeholder="deepseek-v4-flash"
                      aria-invalid={fieldErrors.model !== undefined}
                      aria-describedby={
                        fieldErrors.model === undefined ? undefined : 'settings-text-model-error'
                      }
                      onChange={(event) => {
                        updateDraft({ model: event.target.value })
                        clearFieldError('model')
                      }}
                      className={inputClass(fieldErrors.model !== undefined)}
                    />
                    <FieldError id="settings-text-model-error" message={fieldErrors.model} />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid="settings-text-test"
                    onClick={() => void handleTestText()}
                    disabled={textTesting}
                    className="rounded-full border border-ink px-4 py-1.5 text-xs text-ink transition-colors hover:bg-ink hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {textTesting ? '测试中…' : '测试连接'}
                  </button>
                  <TestResultLine
                    testId="settings-text-test-result"
                    status={textTest}
                    idleText={UNTESTED_TEXT}
                  />
                  <span className="text-[11px] text-muted">
                    使用当前填写值，不保存；只验证连接，不预测长故事耗时。
                  </span>
                </div>
              </section>

              <section
                data-testid="settings-image-section"
                className="rounded-2xl border border-line bg-card px-5 py-4"
              >
                <h2 className="font-story text-lg text-ink">百炼图像</h2>
                <p className="mt-1 text-xs text-muted">
                  阿里百炼 DashScope；密钥仅保存在本机，模型固定不可改。
                </p>

                <div className="mt-4 space-y-3.5">
                  <div>
                    <span className="mb-1 block text-xs text-muted">模型</span>
                    <p
                      data-testid="settings-image-model"
                      className="rounded-lg border border-line bg-[#f1eee4] px-3 py-2 text-sm text-muted"
                    >
                      {view.image.model}
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="settings-image-api-key"
                      className="mb-1 block text-xs text-muted"
                    >
                      百炼 API Key
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="settings-image-api-key"
                        data-testid="settings-image-api-key"
                        type="password"
                        autoComplete="new-password"
                        spellCheck={false}
                        value={imageKeyInput}
                        placeholder={keyHintText(view.image.key)}
                        aria-invalid={fieldErrors.imageKey !== undefined}
                        aria-describedby={joinIds(
                          'settings-image-key-status',
                          fieldErrors.imageKey === undefined ? null : 'settings-image-key-error',
                        )}
                        onChange={(event) => {
                          setImageKeyInput(event.target.value)
                          setImageKeyClearing(false)
                          clearFieldError('imageKey')
                        }}
                        className={inputClass(fieldErrors.imageKey !== undefined)}
                      />
                      <button
                        type="button"
                        data-testid="settings-image-key-clear"
                        aria-label="清除已保存的百炼 API Key"
                        onClick={() => {
                          setImageKeyInput('')
                          setImageKeyClearing(true)
                          clearFieldError('imageKey')
                        }}
                        disabled={
                          !view.image.key.configured &&
                          !imageKeyClearing &&
                          imageKeyInput.length === 0
                        }
                        className="shrink-0 rounded-lg border border-line px-3 text-xs text-muted transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        清除
                      </button>
                    </div>
                    <p
                      id="settings-image-key-status"
                      data-testid="settings-image-key-status"
                      className="mt-1 text-xs text-muted"
                    >
                      {keyStatusLine(view.image.key, imageKeyInput, imageKeyClearing)}
                    </p>
                    <FieldError id="settings-image-key-error" message={fieldErrors.imageKey} />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid="settings-image-test"
                    onClick={() => setImageConfirmOpen(true)}
                    disabled={imageTesting}
                    className="rounded-full border border-ink px-4 py-1.5 text-xs text-ink transition-colors hover:bg-ink hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {imageTesting ? '测试中…' : '测试连接'}
                  </button>
                  <TestResultLine
                    testId="settings-image-test-result"
                    status={imageTest}
                    idleText={UNTESTED_TEXT}
                  />
                  <span className="text-[11px] text-muted">
                    会真实生成 1 张图，约 0.2 元（以控制台计费为准）。
                  </span>
                </div>
              </section>

              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  data-testid="settings-save"
                  disabled={saving}
                  className="rounded-full bg-ink px-6 py-2 text-sm text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? '正在保存…' : '保存'}
                </button>
                {saveStatus === null ? null : (
                  <p
                    role={saveStatus.tone === 'error' ? 'alert' : 'status'}
                    data-testid="settings-save-status"
                    className={
                      saveStatus.tone === 'error' ? 'text-xs text-[#b45309]' : 'text-xs text-accent'
                    }
                  >
                    {saveStatus.text}
                  </p>
                )}
              </div>
            </form>

            <section
              data-testid="settings-data-section"
              className="mt-4 rounded-2xl border border-line bg-card px-5 py-4"
            >
              <h2 className="font-story text-lg text-ink">数据管理</h2>
              <p className="mt-1 text-xs text-muted">
                整库导出与导入，包含故事与插图文件；不包含设置与密钥。
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  data-testid="settings-export"
                  onClick={() => void runArchive('export')}
                  disabled={archiveBusy !== null}
                  className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {archiveBusy === 'export' ? '正在导出…' : '导出故事库…'}
                </button>
                <button
                  type="button"
                  data-testid="settings-import"
                  onClick={() => void runArchive('import')}
                  disabled={archiveBusy !== null}
                  className="rounded-full border border-line bg-card px-4 py-1.5 text-xs text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {archiveBusy === 'import' ? '正在导入…' : '导入故事库…'}
                </button>
              </div>
              {archiveStatus === null ? null : (
                <div
                  role={archiveStatus.tone === 'error' ? 'alert' : 'status'}
                  data-testid="settings-archive-status"
                  data-tone={archiveStatus.tone}
                  className={`mt-4 rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                    archiveStatus.tone === 'error'
                      ? 'border-[#e5b4a0] bg-[#fbeee8] text-[#8a3b1c]'
                      : 'border-line bg-[#f6f3e9] text-ink'
                  }`}
                >
                  <p className="font-semibold">{archiveStatus.title}</p>
                  {archiveStatus.lines.map((line) => (
                    <p key={line} className="mt-0.5 break-all text-muted">
                      {line}
                    </p>
                  ))}
                  {archiveStatus.warnings.length > 0 ? (
                    <details data-testid="settings-import-warnings" className="mt-2">
                      <summary className="cursor-pointer text-muted">
                        警告（{archiveStatus.warnings.length}）
                      </summary>
                      <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                        {archiveStatus.warnings.map((warning) => (
                          <li key={warning} className="break-all text-muted">
                            {warning}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {imageConfirmOpen ? (
        <div
          data-testid="settings-image-cost-confirm"
          role="presentation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-6"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-image-cost-title"
            aria-describedby="settings-image-cost-desc"
            className="w-full max-w-[420px] rounded-2xl border border-line bg-card p-6 shadow-xl"
          >
            <h2 id="settings-image-cost-title" className="font-story text-lg text-ink">
              确认测试图像生成
            </h2>
            <p id="settings-image-cost-desc" className="mt-2 text-sm leading-relaxed text-muted">
              将生成 1 张测试图，约 0.2 元（以控制台计费为准）。图片不会显示、下载或写入故事库。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                autoFocus
                type="button"
                data-testid="settings-image-cost-cancel"
                onClick={() => setImageConfirmOpen(false)}
                className="rounded-full border border-line px-4 py-1.5 text-sm text-muted transition-colors hover:border-ink hover:text-ink"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="settings-image-cost-ok"
                onClick={() => void handleConfirmImageTest()}
                className="rounded-full bg-ink px-4 py-1.5 text-sm text-white transition-opacity hover:opacity-85"
              >
                确认测试
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}

function inputClass(invalid: boolean): string {
  const base =
    'w-full rounded-lg border bg-[#faf9f4] px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-accent'
  return invalid ? `${base} border-[#c2410c]` : `${base} border-line`
}

function joinIds(...ids: Array<string | null>): string | undefined {
  const present = ids.filter((id): id is string => id !== null && id.length > 0)
  return present.length === 0 ? undefined : present.join(' ')
}

/** 密钥输入框下方的状态行：只描述动作，不展示任何密钥内容。 */
function keyStatusLine(key: SecretKeyView, input: string, clearing: boolean): string {
  if (input.length > 0) {
    return '保存后将用新密钥整体覆盖'
  }
  if (clearing) {
    return '保存后将清除已保存的密钥'
  }
  return keyHintText(key)
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (message === undefined) {
    return null
  }
  return (
    <p id={id} data-testid={id} role="alert" className="mt-1 text-xs text-[#b45309]">
      {message}
    </p>
  )
}

function TestResultLine({
  testId,
  status,
  idleText,
}: {
  testId: string
  status: TestStatus
  idleText: string
}) {
  if (status.kind === 'idle') {
    return (
      <span data-testid={testId} data-state="idle" className="text-xs text-muted">
        {idleText}
      </span>
    )
  }
  return (
    <span
      data-testid={testId}
      data-state={status.kind}
      role={status.kind === 'failure' ? 'alert' : 'status'}
      aria-live="polite"
      className={
        status.kind === 'success'
          ? 'text-xs text-accent'
          : status.kind === 'missing'
            ? 'text-xs text-[#7a5b10]'
            : 'text-xs text-[#b45309]'
      }
    >
      {status.text}
    </span>
  )
}
