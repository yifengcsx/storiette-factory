import { describe, expect, it } from 'vitest'
import pkg from '../../package.json'

describe('应用标识与工程脚本', () => {
  it('版本 1.1.0、显示名「小故事工坊」', () => {
    expect(pkg.version).toBe('1.1.0')
    expect(pkg.productName).toBe('小故事工坊')
  })

  it('Electron 精确锁定 45.5.0', () => {
    expect(pkg.devDependencies.electron).toBe('45.5.0')
  })

  it('main 指向 electron-vite 的主进程构建产物，`electron .` 可启动', () => {
    expect(pkg.main).toBe('./out/main/index.js')
  })

  it('必备 npm scripts 齐全', () => {
    for (const script of [
      'dev',
      'build',
      'start',
      'typecheck',
      'test',
      'format',
      'format:check',
      'test:e2e',
    ]) {
      expect(pkg.scripts[script as keyof typeof pkg.scripts]).toBeTruthy()
    }
  })

  it('不引入 ESLint / 路由 / 状态库 / i18n / 组件库', () => {
    const allDependencies = Object.keys({
      ...pkg.dependencies,
      ...pkg.devDependencies,
    }).join(' ')
    expect(allDependencies).not.toMatch(/eslint|react-router|redux|zustand|i18next|antd|mui/i)
  })
})
