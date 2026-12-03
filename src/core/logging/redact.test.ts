import { describe, expect, it } from 'vitest'
import { sanitizeLogMessage } from './redact'

describe('sanitizeLogMessage', () => {
  it('抹掉签名 URL、疑似密钥与 Bearer 凭据，保留其余中文文案（阳性对照）', () => {
    expect(
      sanitizeLogMessage(
        '图像失败 https://signed.example.com/a.png?token=sk-live-abc123\nAuthorization: Bearer eyJhbGciOi.abc',
      ),
    ).toBe('图像失败 [url] Authorization: [key]')

    expect(sanitizeLogMessage('提交图像任务超时')).toBe('提交图像任务超时')
  })

  it('压缩换行与连续空白，去掉首尾空白', () => {
    expect(sanitizeLogMessage('  第一行\n第二行\t第三行  ')).toBe('第一行 第二行 第三行')
  })

  it('超过 200 字截断到 200，恰好 200 字不截断', () => {
    expect(sanitizeLogMessage('雪'.repeat(201))).toHaveLength(200)
    expect(sanitizeLogMessage('雪'.repeat(200))).toHaveLength(200)
  })
})
