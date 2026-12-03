import { existsSync, readFileSync } from 'node:fs'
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

describe('IPC 与超时口径', () => {
  it('写明 17 个 IPC 通道与新增的两个通道', () => {
    expect(readme).toContain('17 个 IPC 通道')
    expect(readme).toContain('story:delete')
    expect(readme).toContain('story:get-active-generation')
  })

  it('写明故事生成 180 秒、测试连接 30 秒，且测试连接不预测长故事耗时', () => {
    expect(readme).toContain('180 秒')
    expect(readme).toContain('30 秒')
    expect(readme).toContain('只验证连接')
    expect(readme).toContain('不预测长故事耗时')
  })

  it('写明 900 字压测是人工门槛、超 180 秒才升 240 秒、不承诺成功率', () => {
    expect(readme).toContain('900 字压测')
    expect(readme).toContain('人工门槛')
    expect(readme).toContain('240 秒')
    expect(readme).toContain('不承诺')
    expect(readme).toContain('成功率')
  })
})

describe('文档链接与历史边界', () => {
  it('README 的所有本地链接都能解析', () => {
    const links = [...readme.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map(
      (match) => match[1],
    )
    const localLinks = links.filter(
      (link) => link !== undefined && !link.startsWith('http') && !link.startsWith('#'),
    )

    for (const link of new Set(localLinks)) {
      const target = resolve(repoRoot, link.split('#')[0] ?? '')
      expect(existsSync(target), `README 链接无法解析：${link}`).toBe(true)
    }
  })

  it('引用 v1.1 提示词设计文档，并保留 v1.0 历史文档与发布说明', () => {
    expect(readme).toContain('06-story-prompt-system-v1.1.md')
    expect(readme).toContain('06-story-prompt-system.md')
    expect(readme).toContain('release-notes-v1.0.0.md')
    expect(readme).toContain('ADR-0003')
  })

  it('v1.0.0 发布说明与 v1.0 提示词文档不被 v1.1 改写', () => {
    const releaseNotes = readFileSync(resolve(repoRoot, 'docs/release-notes-v1.0.0.md'), 'utf8')
    expect(releaseNotes).toContain('Version: 1.0.0')
    expect(releaseNotes).toContain('v1.0.0 发布说明')

    const frozenPrompt = readFileSync(
      resolve(repoRoot, '.scratch/storiette-mvp/design/06-story-prompt-system.md'),
      'utf8',
    )
    expect(frozenPrompt).toContain('为 6–10 岁的中文读者')
    expect(frozenPrompt).toContain('两档共同：总字数硬边界 300–800')
  })
})
