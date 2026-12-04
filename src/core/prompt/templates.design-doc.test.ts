import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AGE_8_9_SCAFFOLDS, AVOID_LIST_HEADERS, DIRECTION_LINE_PREFIX } from './templates'

/**
 * v1.1 提示词文档 §3 与用户消息模板的一致性守卫。
 *
 * 文档是提示词体系的唯一文本来源；这里只锁定方向行、8–9 支架与避免清单
 * 变体的关键短语，避免文档再次漏记或写回旧口径。短语直接取自
 * `templates.ts` 的导出常量，不另抄一份。
 */
const DESIGN_DOC = fileURLToPath(
  new URL(
    '../../../.scratch/storiette-v1.1/design/06-story-prompt-system-v1.1.md',
    import.meta.url,
  ),
)

/** 只取 §3 用户消息模板；系统提示词里的同名字样不参与断言。 */
function userMessageSection(source: string): string {
  const start = source.indexOf('## 3. 用户消息模板')
  const end = source.indexOf('## 4.', start)
  if (start < 0 || end < 0) {
    throw new Error('v1.1 文档缺少 §3 用户消息模板')
  }
  return source.slice(start, end)
}

const section = userMessageSection(readFileSync(DESIGN_DOC, 'utf8'))

describe('v1.1 文档 §3 与用户消息模板一致（防漂移）', () => {
  it('记录倾向主题行：只列除主标签外的所选标签，单选不渲染', () => {
    expect(section).toContain('主标签：勇气')
    expect(section).toContain(`${DIRECTION_LINE_PREFIX}好奇心、分享`)
    expect(section).toContain('单选（所选全部落在主标签上）时不渲染该行')
  })

  it('记录 8–9 方向含「失去」/「身份与归属」时的具体化支架', () => {
    expect(section).toContain(AGE_8_9_SCAFFOLDS['失去'])
    expect(section).toContain(AGE_8_9_SCAFFOLDS['身份与归属'])
  })

  it('记录三种避免清单表头：带方向变体去掉主标签句、无方向与灵感保持原句', () => {
    expect(section).toContain(AVOID_LIST_HEADERS.surpriseWithDirection)
    expect(section).toContain(AVOID_LIST_HEADERS.surprise)
    expect(section).toContain(AVOID_LIST_HEADERS.inspiration)
    expect(section).toContain('带方向的「换一篇」移除「主标签不得与最近一篇相同」')
  })
})
