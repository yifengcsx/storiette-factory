/**
 * spec §6.3 错误模型。
 *
 * 对外错误统一为 `{ code, message, details? }`：`code` 是英文常量，
 * `message` 是简体中文可展示文案，跨 IPC 不携带堆栈。
 */
export const ERROR_CODES = {
  invalidInput: 'E_INVALID_INPUT',
  notFound: 'E_NOT_FOUND',
  busy: 'E_BUSY',
  invalidState: 'E_INVALID_STATE',
  configMissing: 'E_CONFIG_MISSING',
  textApi: 'E_TEXT_API',
  validationFailed: 'E_VALIDATION_FAILED',
  illustrationFailed: 'E_ILLUSTRATION_FAILED',
  cancelled: 'E_CANCELLED',
  db: 'E_DB',
  exportIo: 'E_EXPORT_IO',
  importIo: 'E_IMPORT_IO',
  importFormat: 'E_IMPORT_FORMAT',
  importVersion: 'E_IMPORT_VERSION',
  printIo: 'E_PRINT_IO',
  internal: 'E_INTERNAL',
} as const

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES]

export interface ServiceError {
  code: ErrorCode
  message: string
  details?: unknown
}

const KNOWN_CODES: ReadonlySet<string> = new Set(Object.values(ERROR_CODES))

const INTERNAL_ERROR_MESSAGE = '发生未知错误，请稍后重试'

/** 构造统一形状的对外错误；`details` 仅在提供时出现。 */
export function serviceError(code: ErrorCode, message: string, details?: unknown): ServiceError {
  if (details === undefined) {
    return { code, message }
  }
  return { code, message, details }
}

/**
 * 把任意异常收敛为 `ServiceError`。
 *
 * 只有带已知 `E_*` code 与非空 message 的结构化错误会被原样保留；
 * 其余（含堆栈、原始异常消息）一律映射为 `E_INTERNAL`，不向调用方泄露细节。
 */
export function toServiceError(error: unknown): ServiceError {
  if (isStructuredServiceError(error)) {
    return serviceError(error.code, error.message, error.details)
  }
  return serviceError(ERROR_CODES.internal, INTERNAL_ERROR_MESSAGE)
}

/** IPC 线格式：只保留 code/message/details，堆栈等附加字段不出 core。 */
export function serializeServiceError(error: ServiceError): ServiceError {
  return serviceError(error.code, error.message, error.details)
}

function isStructuredServiceError(
  error: unknown,
): error is { code: ErrorCode; message: string; details?: unknown } {
  if (typeof error !== 'object' || error === null) {
    return false
  }
  const candidate = error as { code?: unknown; message?: unknown }
  return (
    typeof candidate.code === 'string' &&
    KNOWN_CODES.has(candidate.code) &&
    typeof candidate.message === 'string' &&
    candidate.message.length > 0
  )
}
