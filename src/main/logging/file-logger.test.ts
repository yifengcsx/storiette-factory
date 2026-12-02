import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_MAX_LOG_BYTES, createFileLogger } from './file-logger'

let logDir: string

beforeEach(() => {
  logDir = mkdtempSync(join(tmpdir(), 'storiette-log-'))
})

afterEach(() => {
  rmSync(logDir, { recursive: true, force: true })
})

function readLines(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
}

describe('createFileLogger', () => {
  it('默认单文件上限为 5 MB', () => {
    expect(DEFAULT_MAX_LOG_BYTES).toBe(5 * 1024 * 1024)
  })

  it('把 JSON Lines 写入 <logDir>/main.log，并同时输出到控制台', () => {
    const consoleLines: string[] = []
    const logger = createFileLogger({
      logDir,
      now: () => new Date('2026-12-02T00:00:00.000Z'),
      consoleSink: {
        info: (line) => consoleLines.push(line),
        warn: (line) => consoleLines.push(line),
        error: (line) => consoleLines.push(line),
      },
    })

    logger.info('app.start', { version: '0.1.0' })

    const lines = readLines(join(logDir, 'main.log'))
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0])).toEqual({
      ts: '2026-12-02T00:00:00.000Z',
      level: 'info',
      event: 'app.start',
      context: { version: '0.1.0' },
    })
    expect(consoleLines).toEqual(lines)
  })

  it('超过注入的容量上限时轮转一份，旧内容进入 main.log.1', () => {
    const logger = createFileLogger({ logDir, maxBytes: 300, consoleSink: null })

    for (let index = 0; index < 20; index += 1) {
      logger.info('tick', { index })
    }

    expect(readdirSync(logDir).sort()).toEqual(['main.log', 'main.log.1'])
    const current = readLines(join(logDir, 'main.log'))
    const rotated = readLines(join(logDir, 'main.log.1'))

    expect(current.length).toBeLessThan(20)
    expect(statSync(join(logDir, 'main.log.1')).size).toBeLessThanOrEqual(300)
    expect(JSON.parse(current[current.length - 1]).context).toEqual({ index: 19 })

    // 两份文件拼起来是连续的日志序列：轮转文件的末条紧邻当前文件的首条。
    const currentFirstIndex = JSON.parse(current[0]).context.index
    const rotatedLastIndex = JSON.parse(rotated[rotated.length - 1]).context.index
    expect(rotatedLastIndex).toBe(currentFirstIndex - 1)
    for (const line of rotated) {
      expect(JSON.parse(line).context.index).toBeLessThan(currentFirstIndex)
    }
  })

  it('轮转文件与控制台输出都保持脱敏', () => {
    const consoleLines: string[] = []
    const logger = createFileLogger({
      logDir,
      maxBytes: 200,
      consoleSink: {
        info: (line) => consoleLines.push(line),
        warn: (line) => consoleLines.push(line),
        error: (line) => consoleLines.push(line),
      },
    })

    for (let index = 0; index < 6; index += 1) {
      logger.error('http.response', {
        authorization: 'Bearer sk-live-123',
        stored: 'enc:v1:abcdef',
        note: `第 ${index} 次`,
      })
    }

    const fileContent = readdirSync(logDir)
      .map((name) => readFileSync(join(logDir, name), 'utf8'))
      .join('\n')
    const consoleContent = consoleLines.join('\n')

    for (const content of [fileContent, consoleContent]) {
      expect(content).not.toContain('sk-live-123')
      expect(content).not.toContain('abcdef')
      expect(content).toContain('[redacted]')
      expect(content).toContain('第 5 次')
    }
  })

  it('目录不存在时自动创建（含父目录）', () => {
    const nested = join(logDir, 'a', 'b')
    const logger = createFileLogger({ logDir: nested, consoleSink: null })

    logger.warn('scaffold.ready')

    expect(readLines(join(nested, 'main.log'))).toHaveLength(1)
  })
})
