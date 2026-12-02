import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError, serializeServiceError, toServiceError } from './errors'

/** spec §6.3 错误码表的独立快照；此列表是契约的唯一外部真值。 */
const SPEC_CODES = [
  'E_INVALID_INPUT',
  'E_NOT_FOUND',
  'E_BUSY',
  'E_INVALID_STATE',
  'E_CONFIG_MISSING',
  'E_TEXT_API',
  'E_VALIDATION_FAILED',
  'E_ILLUSTRATION_FAILED',
  'E_CANCELLED',
  'E_DB',
  'E_EXPORT_IO',
  'E_IMPORT_IO',
  'E_IMPORT_FORMAT',
  'E_IMPORT_VERSION',
  'E_PRINT_IO',
  'E_INTERNAL',
]

describe('错误码契约', () => {
  it('与 spec §6.3 的 16 个错误码一一对应', () => {
    expect(Object.values(ERROR_CODES).sort()).toEqual([...SPEC_CODES].sort())
  })

  it('每个错误码都以 E_ 开头且为大写常量', () => {
    for (const code of Object.values(ERROR_CODES)) {
      expect(code).toMatch(/^E_[A-Z_]+$/)
    }
  })
})

describe('serviceError', () => {
  it('构造统一形状并保留 details', () => {
    const error = serviceError(ERROR_CODES.configMissing, '缺少文本接口配置', {
      missing: ['text.baseUrl', 'text.apiKey'],
    })

    expect(error).toEqual({
      code: 'E_CONFIG_MISSING',
      message: '缺少文本接口配置',
      details: { missing: ['text.baseUrl', 'text.apiKey'] },
    })
  })

  it('无 details 时不产生该字段', () => {
    expect(serviceError(ERROR_CODES.db, '数据库读写失败')).toEqual({
      code: 'E_DB',
      message: '数据库读写失败',
    })
  })
})

describe('toServiceError', () => {
  it('把已结构化的错误收敛为 ServiceError 且丢弃堆栈', () => {
    const raw = Object.assign(new Error('文本接口鉴权失败'), {
      code: 'E_TEXT_API',
      details: { status: 401 },
    })

    const error = toServiceError(raw)

    expect(error).toEqual({
      code: 'E_TEXT_API',
      message: '文本接口鉴权失败',
      details: { status: 401 },
    })
    expect('stack' in error).toBe(false)
  })

  it('未知异常映射为 E_INTERNAL 且不泄露原始信息', () => {
    const error = toServiceError(new Error('apiKey=sk-secret-123'))

    expect(error.code).toBe('E_INTERNAL')
    expect(error.message).toBe('发生未知错误，请稍后重试')
    expect(JSON.stringify(error)).not.toContain('sk-secret-123')
    expect(JSON.stringify(error)).not.toContain('apiKey')
  })

  it('未知 code 不穿透，按内部错误处理', () => {
    const raw = Object.assign(new Error('boom'), { code: 'E_MADE_UP' })

    expect(toServiceError(raw).code).toBe('E_INTERNAL')
  })
})

describe('serializeServiceError', () => {
  it('跨 IPC 线格式只保留 code/message/details，不含堆栈', () => {
    const raw = Object.assign(new Error('文本接口鉴权失败'), {
      code: 'E_TEXT_API',
      details: { status: 401 },
      stack: 'Error: 文本接口鉴权失败\n    at secret-place',
    })

    const wire = serializeServiceError(toServiceError(raw))

    expect(wire).toEqual({
      code: 'E_TEXT_API',
      message: '文本接口鉴权失败',
      details: { status: 401 },
    })
    expect(Object.keys(wire).sort()).toEqual(['code', 'details', 'message'])
    expect(JSON.stringify(wire)).not.toContain('secret-place')
  })
})
