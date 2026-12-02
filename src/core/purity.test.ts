import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const CORE_DIR = fileURLToPath(new URL('.', import.meta.url))

const FORBIDDEN_RULES: Array<{ name: string; pattern: RegExp }> = [
  { name: "import 'electron'", pattern: /from\s+['"]electron['"]/ },
  { name: 'node:* 内置模块', pattern: /from\s+['"]node:/ },
  { name: 'fs/path/child_process', pattern: /from\s+['"](?:fs|path|child_process)['"]/ },
  { name: 'require()', pattern: /\brequire\s*\(/ },
  {
    name: '动态 import 平台模块',
    pattern: /\bimport\s*\(\s*['"](?:electron|node:|fs|path|child_process)/,
  },
]

function findViolations(source: string): string[] {
  return FORBIDDEN_RULES.filter((rule) => rule.pattern.test(source)).map((rule) => rule.name)
}

function listCoreProductionFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...listCoreProductionFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(fullPath)
    }
  }
  return files.sort()
}

describe('core 纯净度守卫', () => {
  it('守卫规则本身能识别每一类禁止依赖，且不误伤普通的相对导入', () => {
    const violationsSource = [
      "import { app } from 'electron'",
      "import { readFileSync } from 'node:fs'",
      "import { join } from 'path'",
      "import { exec } from 'child_process'",
      "const fs = require('fs')",
      "const mod = await import('node:fs')",
    ]
    for (const source of violationsSource) {
      expect(findViolations(source), `未识别：${source}`).not.toEqual([])
    }

    expect(findViolations("import type { Clock } from './ports'")).toEqual([])
    expect(findViolations("import { storyImageUrl } from '@core/contracts/urls'")).toEqual([])
  })

  it('src/core 生产代码不出现 Electron、Node 文件系统或 require', () => {
    const files = listCoreProductionFiles(CORE_DIR)
    expect(files.length).toBeGreaterThan(5)

    const violations = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8')
      return findViolations(source).map((rule) => `${file.slice(CORE_DIR.length)} 命中 ${rule}`)
    })

    expect(violations).toEqual([])
  })
})
