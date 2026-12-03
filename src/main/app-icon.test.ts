import { describe, expect, it, vi } from 'vitest'
import { applyDockIcon, resolveAppIconPath, type DockAppLike } from './app-icon'

function makeLogger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

function makeDockApp() {
  const setIcon = vi.fn<(iconPath: string) => void>()
  return { app: { dock: { setIcon } }, setIcon }
}

describe('开发期应用图标路径', () => {
  it('主进程产物在 out/main 时解析到仓库根 resources/icon.png', () => {
    expect(resolveAppIconPath('/repo/out/main')).toBe('/repo/resources/icon.png')
  })
})

describe('macOS 开发期 Dock 图标', () => {
  it('图标存在时用 app.dock.setIcon 指向 resources/icon.png', () => {
    const { app, setIcon } = makeDockApp()
    applyDockIcon({
      platform: 'darwin',
      app,
      iconPath: '/repo/resources/icon.png',
      logger: makeLogger(),
      exists: () => true,
    })

    expect(setIcon).toHaveBeenCalledWith('/repo/resources/icon.png')
  })

  it('图标缺失时只记 warn，不设置 Dock、不崩溃', () => {
    const { app, setIcon } = makeDockApp()
    const logger = makeLogger()

    expect(() =>
      applyDockIcon({
        platform: 'darwin',
        app,
        iconPath: '/repo/resources/icon.png',
        logger,
        exists: () => false,
      }),
    ).not.toThrow()

    expect(setIcon).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith('app.icon.missing', {
      path: '/repo/resources/icon.png',
    })
  })

  it('非 macOS 平台不设置 Dock 图标（app.dock 不存在）', () => {
    const setIcon = vi.fn()
    const app: DockAppLike = { dock: { setIcon } }

    applyDockIcon({
      platform: 'win32',
      app,
      iconPath: '/repo/resources/icon.png',
      logger: makeLogger(),
      exists: () => true,
    })

    expect(setIcon).not.toHaveBeenCalled()
  })
})
