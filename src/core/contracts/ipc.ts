import type { ServiceError } from './errors'
import type {
  ActiveGenerationView,
  BuildPrintDocumentInput,
  GenerateInput,
  GenerationEvent,
  GenerationIdInput,
  IllustrationCommandInput,
  ImageTestInput,
  LibraryExportResult,
  LibraryImportResult,
  PrintDocument,
  PrintRunInput,
  PrintRunResult,
  SettingsPatch,
  SettingsView,
  StoryDetail,
  StoryListInput,
  StorySummary,
  StoryIdInput,
  TestResult,
  TextTestInput,
} from './types'

/**
 * IPC 契约：17 个 invoke 通道 + 1 个 main → renderer 单向事件（spec §6.2）。
 *
 * 键名就是 `window.storiette` 的方法名；preload 白名单与 main 的 handler
 * 必须严格按此表绑定，不得新增通道。
 */
export const IPC_CHANNELS = {
  generate: 'story:generate',
  retryGeneration: 'story:retry-generation',
  retryIllustration: 'story:retry-illustration',
  skipIllustration: 'story:skip-illustration',
  cancelGeneration: 'story:cancel-generation',
  listStories: 'story:list',
  loadStory: 'story:load',
  deleteStory: 'story:delete',
  getActiveGeneration: 'story:get-active-generation',
  exportLibrary: 'library:export',
  importLibrary: 'library:import',
  buildPrintDocument: 'story:build-print-document',
  runPrint: 'print:run',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
  testTextConnection: 'settings:test-text',
  testImageConnection: 'settings:test-image',
} as const

export type InvokeMethod = keyof typeof IPC_CHANNELS
export type InvokeChannel = (typeof IPC_CHANNELS)[InvokeMethod]

export const GENERATION_EVENT_CHANNEL = 'story:generation-event'

/** 每个 invoke 通道的入参与出参（不含 IpcResult envelope）。 */
export interface IpcInvokeMap {
  'story:generate': { input: GenerateInput; output: { generationId: string } }
  'story:retry-generation': { input: GenerationIdInput; output: void }
  'story:retry-illustration': { input: IllustrationCommandInput; output: void }
  'story:skip-illustration': { input: IllustrationCommandInput; output: void }
  'story:cancel-generation': { input: GenerationIdInput; output: void }
  'story:list': { input: StoryListInput; output: StorySummary[] }
  'story:load': { input: StoryIdInput; output: StoryDetail }
  'story:delete': { input: StoryIdInput; output: void }
  'story:get-active-generation': { input: void; output: ActiveGenerationView | null }
  'library:export': { input: void; output: LibraryExportResult }
  'library:import': { input: void; output: LibraryImportResult }
  'story:build-print-document': { input: BuildPrintDocumentInput; output: PrintDocument }
  'print:run': { input: PrintRunInput; output: PrintRunResult }
  'settings:get': { input: void; output: SettingsView }
  'settings:update': { input: SettingsPatch; output: SettingsView }
  'settings:test-text': { input: TextTestInput | undefined; output: TestResult }
  'settings:test-image': { input: ImageTestInput; output: TestResult }
}

export type InvokeInput<C extends InvokeChannel> = IpcInvokeMap[C]['input']
export type InvokeOutput<C extends InvokeChannel> = IpcInvokeMap[C]['output']

/** 跨 IPC 的线格式：失败也走正常返回，不跨 contextBridge 抛自定义错误。 */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: ServiceError }

/** preload 暴露给渲染进程的完整 API：17 个 invoke 方法 + 事件订阅。 */
export interface StorietteApi {
  generate(input: GenerateInput): Promise<IpcResult<InvokeOutput<'story:generate'>>>
  retryGeneration(
    input: GenerationIdInput,
  ): Promise<IpcResult<InvokeOutput<'story:retry-generation'>>>
  retryIllustration(
    input: IllustrationCommandInput,
  ): Promise<IpcResult<InvokeOutput<'story:retry-illustration'>>>
  skipIllustration(
    input: IllustrationCommandInput,
  ): Promise<IpcResult<InvokeOutput<'story:skip-illustration'>>>
  cancelGeneration(
    input: GenerationIdInput,
  ): Promise<IpcResult<InvokeOutput<'story:cancel-generation'>>>
  listStories(input: StoryListInput): Promise<IpcResult<InvokeOutput<'story:list'>>>
  loadStory(input: StoryIdInput): Promise<IpcResult<InvokeOutput<'story:load'>>>
  deleteStory(input: StoryIdInput): Promise<IpcResult<InvokeOutput<'story:delete'>>>
  getActiveGeneration(): Promise<IpcResult<InvokeOutput<'story:get-active-generation'>>>
  exportLibrary(): Promise<IpcResult<InvokeOutput<'library:export'>>>
  importLibrary(): Promise<IpcResult<InvokeOutput<'library:import'>>>
  buildPrintDocument(
    input: BuildPrintDocumentInput,
  ): Promise<IpcResult<InvokeOutput<'story:build-print-document'>>>
  runPrint(input: PrintRunInput): Promise<IpcResult<InvokeOutput<'print:run'>>>
  getSettings(): Promise<IpcResult<InvokeOutput<'settings:get'>>>
  updateSettings(patch: SettingsPatch): Promise<IpcResult<InvokeOutput<'settings:update'>>>
  testTextConnection(input?: TextTestInput): Promise<IpcResult<InvokeOutput<'settings:test-text'>>>
  testImageConnection(
    input: ImageTestInput,
  ): Promise<IpcResult<InvokeOutput<'settings:test-image'>>>
  onGenerationEvent(listener: (event: GenerationEvent) => void): () => void
}

/**
 * 运行时方法名清单：供 preload 白名单与契约测试使用。
 * `api.typecheck.ts` 用类型断言保证它与 `StorietteApi` 的键完全一致。
 */
export const STORIETTE_API_METHODS = [
  ...(Object.keys(IPC_CHANNELS) as InvokeMethod[]),
  'onGenerationEvent',
] as const
