/**
 * 主进程装配的可测接缝（spec §6.1、26 号票）。
 *
 * 本模块不 import Electron：DB 失败退出、测试 env、退出取消与启动清扫
 * 都以注入的 app/dialog/window 桩驱动，生产装配在 `index.ts` 完成。
 */

import type Database from 'better-sqlite3'
import { toServiceError } from '@core/contracts/errors'
import type { TextClient } from '@core/contracts/ports'
import type { GenerationEvent } from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'
import { createTextClient, type TextClientOptions } from './ai/text-client'
import { openDatabase } from './db/open-database'
import { runMigrations } from './db/migrations'

export interface TestHooks {
  userDataDir: string | null
  imageBaseUrl: string | null
}

/** 测试连接独立 30 秒超时：只验证连接，不预测长故事耗时（spec §6）。 */
export const TEST_TEXT_TIMEOUT_MS = 30_000

export interface MainTextClients {
  /** 故事生成：单次 240 秒（默认，900 字压测后升档），429 退避重试一次。 */
  story: TextClient
  /** 设置页测试连接：30 秒短超时，独立实例。 */
  test: TextClient
}

export interface MainTextClientOptions {
  logger: Logger
  /** 测试可替换工厂；生产使用真实文本客户端。 */
  create?: (options: TextClientOptions) => TextClient
}

/**
 * 装配两个互不共用超时的文本客户端（spec §6）。
 *
 * 端口签名不变：两者共用文本接口配置与密钥，但故事生成 240 秒、
 * 测试连接 30 秒，避免测试连接用长超时误导耗时预期。
 */
export function createMainTextClients(options: MainTextClientOptions): MainTextClients {
  const create = options.create ?? createTextClient
  return {
    story: create({ logger: options.logger }),
    test: create({ logger: options.logger, timeoutMs: TEST_TEXT_TIMEOUT_MS }),
  }
}

export interface ErrorDialogLike {
  showErrorBox(title: string, content: string): void
}

export interface QuitAppLike {
  exit(code: number): void
}

export interface OpenDatabaseOptions {
  dbPath: string
  dialog: ErrorDialogLike
  app: QuitAppLike
  logger: Logger
  /** 测试可替换；生产使用 17 号票的真实打开逻辑。 */
  open?: (filePath: string) => Database.Database
  /** 测试可替换；生产使用 17 号票的有序迁移。 */
  migrate?: (db: Database.Database) => void
}

const DB_FAILURE_TITLE = '无法打开故事库'
const DB_FAILURE_FALLBACK = '故事库无法打开，应用将退出'

/**
 * 打开故事库；失败显示阻塞错误并 `app.exit(1)`，返回 `null`。
 *
 * 硬边界：不自动重建、不清空、不换新库（spec S15）；错误与日志都不带
 * 绝对路径，只有中文文案与错误码。
 */
export function openDatabaseOrExit(options: OpenDatabaseOptions): Database.Database | null {
  try {
    const db = (options.open ?? openDatabase)(options.dbPath)
    const migrate = options.migrate ?? runMigrations
    try {
      migrate(db)
      return db
    } catch (error) {
      try {
        db.close()
      } catch {
        // 关闭失败不覆盖原始迁移错误。
      }
      throw error
    }
  } catch (error) {
    const failure = toServiceError(error)
    options.logger.error('app.db.open-failed', { code: failure.code })
    options.dialog.showErrorBox(
      DB_FAILURE_TITLE,
      failure.code === 'E_DB' ? failure.message : DB_FAILURE_FALLBACK,
    )
    options.app.exit(1)
    return null
  }
}

export interface GenerationEventSourceLike {
  subscribe(listener: (event: GenerationEvent) => void): () => void
}

export interface GenerationTracker {
  /** 当前非终态会话；`done`/`cancelled` 后为 null。 */
  activeGenerationId(): string | null
  dispose(): void
}

/**
 * 从事件流跟踪当前会话（`before-quit` 取消用）。
 *
 * `failed` 仍算非终态：会话仍占用 StoryService 并可能留有临时插图，
 * 退出前取消才能清理。历史会话的终态事件不会误清新会话。
 */
export function createGenerationTracker(source: GenerationEventSourceLike): GenerationTracker {
  let activeId: string | null = null
  const unsubscribe = source.subscribe((event) => {
    switch (event.type) {
      case 'state':
      case 'illustration':
        activeId = event.generationId
        return
      case 'done':
      case 'cancelled':
        if (activeId === event.generationId) {
          activeId = null
        }
        return
      case 'failed':
        // 失败会话仍保留在 StoryService，退出前照常取消以清理临时文件。
        return
    }
  })
  return {
    activeGenerationId: () => activeId,
    dispose: unsubscribe,
  }
}

export interface BeforeQuitEvent {
  preventDefault(): void
}

export interface BeforeQuitOptions {
  tracker: Pick<GenerationTracker, 'activeGenerationId'>
  cancel(generationId: string): Promise<void>
  /** 调用真正的 `app.quit()`；再次触发 before-quit 时放行。 */
  quit(): void
  logger: Logger
  /** 短超时：退出不能被网络取消无限拖住。 */
  timeoutMs: number
}

/** 退出等待取消的上限（spec §3.5 / 26 号票风险项）。 */
export const DEFAULT_QUIT_CANCEL_TIMEOUT_MS = 2000

type CancelOutcome = 'done' | 'failed' | 'timeout'

/**
 * `before-quit`：若存在非终态会话，先阻止退出并调用 `cancelGeneration`，
 * 等待其完成或短超时后再放行。取消过程不写故事库。
 */
export function createBeforeQuitHandler(
  options: BeforeQuitOptions,
): (event: BeforeQuitEvent) => void {
  let releasing = false

  return (event) => {
    if (releasing) {
      return
    }
    const generationId = options.tracker.activeGenerationId()
    if (generationId === null) {
      return
    }

    event.preventDefault()
    releasing = true

    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<CancelOutcome>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), options.timeoutMs)
    })
    const cancellation: Promise<CancelOutcome> = options.cancel(generationId).then(
      (): CancelOutcome => 'done',
      (error: unknown): CancelOutcome => {
        options.logger.warn('app.quit.cancel-failed', {
          generationId,
          reason: error instanceof Error ? error.name : 'unknown',
        })
        return 'failed'
      },
    )

    void Promise.race([cancellation, timeout]).then((outcome) => {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
      if (outcome === 'done') {
        options.logger.info('app.quit.cancel-done', { generationId })
      } else if (outcome === 'timeout') {
        options.logger.warn('app.quit.cancel-timeout', { generationId })
      }
      options.quit()
    })
  }
}

export interface SweepResultLike {
  sweptTemp: number
  sweptOrphans: number
  errors: number
}

export interface ReadyToShowWindowLike {
  once(event: 'ready-to-show', listener: () => void): void
}

/**
 * 首个窗口 `ready-to-show` 后后台执行 18 号票的启动清扫。
 *
 * 不 `await`、不阻塞首屏；清扫自身失败也只记日志。
 */
export function scheduleSweepAfterShow(
  window: ReadyToShowWindowLike,
  sweep: () => Promise<SweepResultLike>,
  logger: Logger,
): void {
  window.once('ready-to-show', () => {
    void sweep()
      .then((result) => {
        logger.info('illustration.sweep.done', {
          sweptTemp: result.sweptTemp,
          sweptOrphans: result.sweptOrphans,
          errors: result.errors,
        })
      })
      .catch((error: unknown) => {
        logger.warn('illustration.sweep.failed', {
          reason: error instanceof Error ? error.name : 'unknown',
        })
      })
  })
}

export interface TestHooks {
  userDataDir: string | null
  imageBaseUrl: string | null
}

/**
 * 仅 `STORIETTE_E2E === '1'` 时读取两个登记过的测试 env（DT08）。
 *
 * 生产默认绝不读取：变量存在也不会生效，保证路径与服务覆盖不会泄漏。
 */
export function resolveTestHooks(env: Record<string, string | undefined>): TestHooks {
  if (env['STORIETTE_E2E'] !== '1') {
    return { userDataDir: null, imageBaseUrl: null }
  }
  return {
    userDataDir: nonEmpty(env['STORIETTE_USER_DATA_DIR']),
    imageBaseUrl: nonEmpty(env['STORIETTE_IMAGE_BASE_URL']),
  }
}

function nonEmpty(value: string | undefined): string | null {
  if (value === undefined) {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}
