import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, app, dialog, ipcMain, safeStorage, session } from 'electron'
import type { OpenDialogOptions } from 'electron'
import type { Logger } from '@core/logging/logger'
import { createSettingsService } from '@core/settings/settings-service'
import { createStoryService, type StoryService } from '@core/story-service/story-service'
import { createImageClient } from './ai/image-client'
import { applyDockIcon, resolveAppIconPath } from './app-icon'
import {
  DEFAULT_QUIT_CANCEL_TIMEOUT_MS,
  createBeforeQuitHandler,
  createGenerationTracker,
  createMainTextClients,
  openDatabaseOrExit,
  resolveTestHooks,
  scheduleSweepAfterShow,
} from './assembly'
import {
  createZipLibraryArchive,
  defaultLibraryFileName as libraryExportFileName,
} from './archive/zip-library-archive'
import { buildContentSecurityPolicy } from './csp'
import { registerIpcHandlers, type IpcDialogs, type PrintRunner } from './ipc/channels'
import { attachGenerationEventForwarding } from './ipc/events'
import { createFileLogger } from './logging/file-logger'
import { printSystem, printToPdf } from './print/print-runner'
import { createSettingsStore } from './repositories/settings-store'
import { createStoryRepository } from './repositories/story-repository'
import { installImageProtocol, registerImageSchemePrivileges } from './security/image-protocol'
import { createSecretCipher } from './security/secret-cipher'
import { createIllustrationStore } from './storage/illustration-store'
import { systemClock } from './system-clock'

/**
 * 主进程装配根（spec §6.1、26 号票）。
 *
 * 顺序：logger → DB → stores/repos → cipher → clients → services → archive
 * → print runner → protocol → IPC → window。单实例锁与窗口行为沿用 11 号票。
 *
 * 测试钩子只在 `STORIETTE_E2E === '1'` 时读取（DT08）；生产默认不改变
 * userData 与图像 Base URL。
 */

const testHooks = resolveTestHooks(process.env)
if (testHooks.userDataDir !== null) {
  // app.setPath 要求目录已存在；仅 E2E 临时目录走这里。
  mkdirSync(testHooks.userDataDir, { recursive: true })
  app.setPath('userData', testHooks.userDataDir)
}

const isDev = Boolean(process.env['ELECTRON_RENDERER_URL'])
const userDataPath = app.getPath('userData')
const databasePath = join(userDataPath, 'library.db')
const illustrationsRoot = join(userDataPath, 'illustrations')

const logger: Logger = createFileLogger({ logDir: join(userDataPath, 'logs') })

let mainWindow: BrowserWindow | null = null
let sweepScheduled = false
type Sweep = () => Promise<{ sweptTemp: number; sweptOrphans: number; errors: number }>

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
}

// 自定义图片协议必须在 ready 之前声明为 privileged（spec §5.3、25 号票）。
registerImageSchemePrivileges()

function createElectronDialogs(): IpcDialogs {
  return {
    showSaveDialog: (options) => dialog.showSaveDialog(options),
    showOpenDialog: (options) =>
      dialog.showOpenDialog({
        title: options.title,
        properties: options.properties as OpenDialogOptions['properties'],
        filters: options.filters,
      }),
  }
}

async function createMainWindow(storyService: StoryService, sweep: Sweep | null): Promise<void> {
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

  // 先显示窗口，再在后台清扫；清扫失败不阻塞首屏（spec §2.5）。
  window.once('ready-to-show', () => {
    window.show()
  })
  if (sweep !== null && !sweepScheduled) {
    sweepScheduled = true
    scheduleSweepAfterShow(window, sweep, logger)
  }

  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
  })

  // 无外部链接：拒绝窗口内的一切新窗口/弹窗请求。
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  // 生成事件只发给主窗口；窗口销毁时退订（spec §6.2）。
  attachGenerationEventForwarding({ story: storyService, window, logger })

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

      // macOS 开发期 Dock 图标（18 号票）；缺失只记 warn，不影响启动。
      applyDockIcon({
        platform: process.platform,
        app,
        iconPath: resolveAppIconPath(__dirname),
        logger,
      })

      const db = openDatabaseOrExit({ dbPath: databasePath, dialog, app, logger })
      if (db === null) {
        return
      }

      const settingsStore = createSettingsStore(db)
      const storyRepository = createStoryRepository(db)
      const illustrationStore = createIllustrationStore({ rootDir: userDataPath, logger })
      const cipher = createSecretCipher(safeStorage)
      // 故事生成 240 秒、测试连接 30 秒，两个实例不共用超时（spec §6 + 票 21 升档）。
      const { story: storyTextClient, test: testTextClient } = createMainTextClients({ logger })
      const imageClient = createImageClient({
        logger,
        ...(testHooks.imageBaseUrl === null ? {} : { baseUrl: testHooks.imageBaseUrl }),
      })
      const settingsService = createSettingsService({
        store: settingsStore,
        cipher,
        textClient: testTextClient,
        imageClient,
        clock: systemClock,
        logger,
      })
      const archive = createZipLibraryArchive({
        rootDir: userDataPath,
        repository: storyRepository,
        illustrationStore,
        clock: systemClock,
        logger,
      })
      const storyService = createStoryService({
        textClient: storyTextClient,
        imageClient,
        repository: storyRepository,
        settingsStore,
        illustrationStore,
        archive,
        cipher,
        clock: systemClock,
        logger,
      })
      const printRunner: PrintRunner = { printToPdf, printSystem }

      registerIpcHandlers({
        ipcMain,
        story: storyService,
        settings: settingsService,
        dialogs: createElectronDialogs(),
        printRunner,
        logger,
        getMainWindow: () => mainWindow,
        defaultLibraryFileName: () => libraryExportFileName(systemClock.now()),
      })
      installImageProtocol({ illustrationsRoot, logger })

      const tracker = createGenerationTracker(storyService)
      app.on(
        'before-quit',
        createBeforeQuitHandler({
          tracker,
          cancel: (generationId) => storyService.cancelGeneration({ generationId }),
          quit: () => app.quit(),
          logger,
          timeoutMs: DEFAULT_QUIT_CANCEL_TIMEOUT_MS,
        }),
      )

      await createMainWindow(storyService, () =>
        illustrationStore.sweep({ repository: storyRepository, logger }),
      )

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          void createMainWindow(storyService, null)
        }
      })
    })
    .catch((error: unknown) => {
      logger.error('app.start.failed', {
        message: error instanceof Error ? error.name : 'unknown',
      })
      app.quit()
    })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
