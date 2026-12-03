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
    expect(pkg.description).not.toContain('6–10 岁')

    expect(readme).toContain('6–12 岁')
    expect(readme).not.toContain('6–10 岁')
  })

  it('不写年级标签', () => {
    expect(readme).not.toMatch(/[一二三四五六]年级/)
  })
})

describe('v1.1 产品能力清单', () => {
  it('说明三档新年龄带与旧 8–10 只读语义', () => {
    for (const band of ['6–7 岁', '8–9 岁', '10–12 岁', '8–10 岁']) {
      expect(readme).toContain(band)
    }
    expect(readme).toContain('只读')
    expect(readme).toContain('旧')
  })

  it('说明随机惊喜方向：最多 3 个、主标签来自所选、其余作软提示', () => {
    expect(readme).toContain('最多 3 个')
    expect(readme).toContain('倾向主题')
    expect(readme).toContain('软提示')
    expect(readme).toContain('主标签')
  })

  it('说明主角类型：不限/人类/动物、24 动物＋16 人类', () => {
    expect(readme).toContain('不限')
    expect(readme).toContain('人类')
    expect(readme).toContain('动物')
    expect(readme).toContain('24')
    expect(readme).toContain('16')
  })

  it('说明书架删除：二次确认、硬删、插图一并删除、备份恢复语义', () => {
    expect(readme).toContain('二次确认')
    expect(readme).toContain('不可恢复')
    expect(readme).toContain('硬删')
    expect(readme).toContain('备份恢复')
    expect(readme).toContain('ADR-0003')
  })

  it('说明失败原因与窗口重载恢复入口', () => {
    for (const label of [
      '等待超时',
      '网络异常',
      '鉴权失败',
      '请求过多',
      '校验未通过',
      '插图未完成',
      '其他问题',
    ]) {
      expect(readme).toContain(label)
    }
    expect(readme).toContain('恢复')
    expect(readme).toContain('窗口重载')
  })

  it('说明 App 图标：开发期 Dock 可见，打包不在本版', () => {
    expect(readme).toContain('Dock')
    expect(readme).toContain('icon.icns')
    expect(readme).toContain('打包')
  })

  it('不再声称尚未实现、两档年龄带或书架无删除', () => {
    expect(readme).not.toContain('尚未实现')
    expect(readme).not.toContain('两档')
    expect(readme).not.toContain('记住上次')
    expect(readme).not.toContain('删除故事、编辑故事')
    expect(readme).not.toContain('15 个白名单')
  })
})