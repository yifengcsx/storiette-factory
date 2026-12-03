import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import pkg from '../../package.json'

/**
 * 产品文案契约（v1.1 20 号票）：README 与包描述是用户看到的产品说明，
 * 必须与当前实现一致。断言只锁用户可验证的事实与文档链接，不锁具体行文。
 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readme = readFileSync(resolve(repoRoot, 'README.md'), 'utf8')

describe('产品年龄口径', () => {
  it('README 与包描述都写 6–12 岁，不再写 6–10 岁', () => {
    expect(pkg.description).toContain('6–12 岁')
    expect(pkg.description).not.toContain('6–10')

    expect(readme).toContain('6–12 岁')
    expect(readme).not.toContain('6–10')
  })

  it('不写年级标签', () => {
    expect(readme).not.toMatch(/[一二三四五六]年级/)
  })
})