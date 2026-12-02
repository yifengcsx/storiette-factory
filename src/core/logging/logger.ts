/**
 * `Logger` 端口与日志脱敏纯函数。
 *
 * 日志格式为 JSON Lines，字段至少 `ts`、`level`、`event`、`context`；
 * 控制台与文件实现共用这里的脱敏与序列化，保证任何出口都不出现
 * `Authorization`、API Key、`enc:v1:` 密文或 `Bearer ` 凭据。
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type LogContext = Record<string, unknown>

export interface Logger {
  debug(event: string, context?: LogContext): void
  info(event: string, context?: LogContext): void
  warn(event: string, context?: LogContext): void
  error(event: string, context?: LogContext): void
}

export interface LogEntry {
  ts: string
  level: LogLevel
  event: string
  context?: LogContext
}

const REDACTED = '[redacted]'

const SENSITIVE_KEY_PATTERN = /authorization|api[-_]?key|bearer|enc:v1:/i
const SENSITIVE_VALUE_PATTERN = /enc:v1:|bearer\s/i

export function formatLogLine(entry: LogEntry): string {
  return JSON.stringify({
    ts: entry.ts,
    level: entry.level,
    event: entry.event,
    context: redactLogContext(entry.context ?? {}),
  })
}

export function redactLogContext(context: LogContext): LogContext {
  return redactRecord(context)
}

function redactRecord(record: Record<string, unknown>): LogContext {
  const output: LogContext = {}
  for (const [key, value] of Object.entries(record)) {
    output[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redactValue(value)
  }
  return output
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return SENSITIVE_VALUE_PATTERN.test(value) ? REDACTED : value
  }
  if (Array.isArray(value)) {
    return value.map(redactValue)
  }
  if (value !== null && typeof value === 'object') {
    return redactRecord(value as Record<string, unknown>)
  }
  return value
}
