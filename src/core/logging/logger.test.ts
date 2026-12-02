import { describe, expect, it } from 'vitest'
import { formatLogLine } from './logger'

function parse(line: string): Record<string, unknown> {
  return JSON.parse(line) as Record<string, unknown>
}

const TS = '2026-12-02T03:04:05.000Z'

describe('formatLogLine', () => {
  it('输出 JSON Lines，字段至少 ts/level/event/context', () => {
    const line = formatLogLine({
      ts: TS,
      level: 'info',
      event: 'app.start',
      context: { version: '0.1.0' },
    })

    expect(parse(line)).toEqual({
      ts: TS,
      level: 'info',
      event: 'app.start',
      context: { version: '0.1.0' },
    })
  })

  it('无 context 时仍输出空对象字段', () => {
    expect(parse(formatLogLine({ ts: TS, level: 'debug', event: 'noop' })).context).toEqual({})
  })

  it('按敏感键名整段脱敏，包含嵌套对象', () => {
    const line = formatLogLine({
      ts: TS,
      level: 'error',
      event: 'settings.update',
      context: {
        Authorization: 'Bearer sk-live-123',
        apiKey: 'sk-live-456',
        nested: { dashscopeApiKey: 'sk-image-789', 'enc:v1:': 'ciphertext' },
        bearer: 'token-abc',
      },
    })

    expect(line).not.toContain('sk-live-123')
    expect(line).not.toContain('sk-live-456')
    expect(line).not.toContain('sk-image-789')
    expect(line).not.toContain('ciphertext')
    expect(line).not.toContain('token-abc')
    expect(parse(line).context).toEqual({
      Authorization: '[redacted]',
      apiKey: '[redacted]',
      nested: { dashscopeApiKey: '[redacted]', 'enc:v1:': '[redacted]' },
      bearer: '[redacted]',
    })
  })

  it('值含 Bearer 或 enc:v1: 时整段替换，即使键名无害', () => {
    const line = formatLogLine({
      ts: TS,
      level: 'warn',
      event: 'http.response',
      context: { header: 'Bearer sk-secret', stored: 'enc:v1:abcdef', note: '普通信息' },
    })

    expect(line).not.toContain('sk-secret')
    expect(line).not.toContain('abcdef')
    expect(parse(line).context).toEqual({
      header: '[redacted]',
      stored: '[redacted]',
      note: '普通信息',
    })
  })

  it('数组里的敏感值与敏感键同样脱敏', () => {
    const line = formatLogLine({
      ts: TS,
      level: 'info',
      event: 'batch',
      context: { items: ['Bearer sk-1', { apiKey: 'sk-2' }, 42, null] },
    })

    expect(line).not.toContain('sk-1')
    expect(line).not.toContain('sk-2')
    expect(parse(line).context).toEqual({
      items: ['[redacted]', { apiKey: '[redacted]' }, 42, null],
    })
  })
})
