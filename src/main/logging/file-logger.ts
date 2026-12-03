import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { LogContext, Logger, LogLevel } from '@core/logging/logger'
import { formatLogLine } from '@core/logging/logger'

/** spec §1/S17：单文件上限 5 MB，超限轮转一份。 */
export const DEFAULT_MAX_LOG_BYTES = 5 * 1024 * 1024
export const LOG_FILE_NAME = 'main.log'

export interface FileLoggerOptions {
  /** 日志目录；生产为 `<userData>/logs`，测试注入临时目录。 */
  logDir: string
  /** 轮转阈值，默认 5 MB；测试用更小值触发轮转。 */
  maxBytes?: number
  now?: () => Date
  /** 测试可注入收集器或传 `null` 静默控制台。 */
  consoleSink?: Pick<Console, 'info' | 'warn' | 'error'> | null
  fileName?: string
}

/**
 * 主进程日志实现：控制台 + `<logDir>/main.log`，均为脱敏后的 JSON Lines。
 *
 * 写入是同步的：单用户桌面应用日志量小，同步写保证退出前不丢行，
 * 也让轮转行为可被确定性测试。写入失败只静默降级到控制台，不影响应用。
 */
export function createFileLogger(options: FileLoggerOptions): Logger {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_LOG_BYTES
  const now = options.now ?? (() => new Date())
  const consoleSink = options.consoleSink === undefined ? console : options.consoleSink
  const filePath = join(options.logDir, options.fileName ?? LOG_FILE_NAME)

  const write = (level: LogLevel, event: string, context?: LogContext): void => {
    const line = formatLogLine({ ts: now().toISOString(), level, event, context })

    if (consoleSink) {
      if (level === 'error') {
        consoleSink.error(line)
      } else if (level === 'warn') {
        consoleSink.warn(line)
      } else {
        consoleSink.info(line)
      }
    }

    try {
      mkdirSync(options.logDir, { recursive: true })
      rotateIfNeeded(filePath, maxBytes, Buffer.byteLength(line, 'utf8') + 1)
      appendFileSync(filePath, `${line}\n`, 'utf8')
    } catch {
      // 日志失败不得阻塞应用；控制台已尽力保留同一行。
    }
  }

  return {
    debug: (event, context) => write('debug', event, context),
    info: (event, context) => write('info', event, context),
    warn: (event, context) => write('warn', event, context),
    error: (event, context) => write('error', event, context),
  }
}

function rotateIfNeeded(filePath: string, maxBytes: number, incomingBytes: number): void {
  if (!existsSync(filePath)) {
    return
  }
  const currentBytes = statSync(filePath).size
  if (currentBytes === 0 || currentBytes + incomingBytes <= maxBytes) {
    return
  }
  const rotatedPath = `${filePath}.1`
  rmSync(rotatedPath, { force: true })
  renameSync(filePath, rotatedPath)
}
