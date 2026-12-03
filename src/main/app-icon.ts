import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Logger } from '@core/logging/logger'

/**
 * macOS 开发期 Dock 图标的可测接缝（18 号票、spec §7）。
 *
 * 本模块不 import Electron：平台与 dock 端口由调用方注入，生产装配在
 * `index.ts` 完成。图标落在仓库根 `resources/`；`/build/` 被 gitignore，
 * 不能作为运行期资源。
 */

/** 开发运行时主进程产物在 `out/main`，资源在仓库根 `resources/`。 */
export function resolveAppIconPath(mainDir: string): string {
  return join(mainDir, '..', '..', 'resources', 'icon.png')
}

/** Electron `app.dock` 的最小端口；非 macOS 平台不存在。 */
export interface DockAppLike {
  dock?: { setIcon(iconPath: string): void } | undefined
}

export interface ApplyDockIconOptions {
  platform: NodeJS.Platform
  app: DockAppLike
  iconPath: string
  logger: Logger
  /** 测试可替换；生产使用 `existsSync`。 */
  exists?: (path: string) => boolean
}

/** macOS 开发期把 Dock 图标换成 `resources/icon.png`；其他平台不处理。 */
export function applyDockIcon(options: ApplyDockIconOptions): void {
  const { platform, app, iconPath, logger } = options
  if (platform !== 'darwin') {
    return
  }
  const exists = options.exists ?? existsSync
  if (!exists(iconPath)) {
    logger.warn('app.icon.missing', { path: iconPath })
    return
  }
  app.dock?.setIcon(iconPath)
}
