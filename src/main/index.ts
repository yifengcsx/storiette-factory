import { join } from 'node:path'
import { BrowserWindow, app, session } from 'electron'
import type { Logger } from '@core/logging/logger'
import { buildContentSecurityPolicy } from './csp'
import { createFileLogger } from './logging/file-logger'

const isDev = Boolean(process.env['ELECTRON_RENDERER_URL'])

const logger: Logger = createFileLogger({ logDir: join(app.getPath('userData'), 'logs') })

let mainWindow: BrowserWindow | null = null

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
}

async function createMainWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 880,
    minHeight: 600,
    show: false,
    title: '小故事工坊',
    backgroundColor: '#F4F1E8',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  mainWindow = window

  window.once('ready-to-show', () => {
    window.show()
  })

  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
  })

  // 无外部链接：拒绝窗口内的一切新窗口/弹窗请求。
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (process.env['ELECTRON_RENDERER_URL']) {
    await window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    await window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function installContentSecurityPolicy(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [buildContentSecurityPolicy({ dev: isDev })],
      },
    })
  })
}

if (hasSingleInstanceLock) {
  // 第二实例不再开窗，只聚焦已有窗口（spec §1）。
  app.on('second-instance', () => {
    if (!mainWindow) {
      return
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    }
    mainWindow.focus()
  })

  app
    .whenReady()
    .then(async () => {
      installContentSecurityPolicy()
      logger.info('app.start', {
        version: app.getVersion(),
        platform: process.platform,
        dev: isDev,
      })
      await createMainWindow()

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          void createMainWindow()
        }
      })
    })
    .catch((error: unknown) => {
      logger.error('app.start.failed', {
        message: error instanceof Error ? error.message : 'unknown',
      })
      app.quit()
    })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
