import { describe, expect, it } from 'vitest'
import { buildContentSecurityPolicy } from './csp'

function directive(policy: string, name: string): string | undefined {
  return policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `))
}

describe('生产 CSP', () => {
  const policy = buildContentSecurityPolicy({ dev: false })

  it('脚本只允许 self，不含 unsafe-inline / unsafe-eval / 通配符', () => {
    expect(directive(policy, 'script-src')).toBe("script-src 'self'")
    expect(policy).not.toContain('unsafe-eval')
    expect(policy).not.toContain('*')
  })

  it('默认与连接都只允许 self', () => {
    expect(directive(policy, 'default-src')).toBe("default-src 'self'")
    expect(directive(policy, 'connect-src')).toBe("connect-src 'self'")
  })

  it('图片允许 self、data: 与 storiette-image:', () => {
    const imgSrc = directive(policy, 'img-src') ?? ''
    expect(imgSrc).toContain("'self'")
    expect(imgSrc).toContain('data:')
    expect(imgSrc).toContain('storiette-image:')
  })

  it('样式允许 Tailwind 内联样式所需的 unsafe-inline', () => {
    expect(directive(policy, 'style-src')).toContain("'unsafe-inline'")
  })

  it('不引入 file://（插图只走 storiette-image:）', () => {
    expect(policy).not.toContain('file:')
    expect(directive(policy, 'img-src') ?? '').not.toContain('file:')
  })
})

describe('开发 CSP', () => {
  const policy = buildContentSecurityPolicy({ dev: true })

  it('为 Vite HMR 放行内联脚本与 websocket 连接', () => {
    expect(directive(policy, 'script-src')).toContain("'unsafe-inline'")
    expect(directive(policy, 'connect-src')).toContain('ws:')
    expect(directive(policy, 'connect-src')).toContain('http:')
  })

  it('图片协议在生产与开发一致放行', () => {
    expect(directive(policy, 'img-src')).toContain('storiette-image:')
  })
})
