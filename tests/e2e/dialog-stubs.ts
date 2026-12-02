import type { ElectronApplication } from '@playwright/test'

/**
 * 对话框桩（31 号票）：用 `electronApp.evaluate` 在 main 进程覆写
 * `dialog.showSaveDialog` / `showOpenDialog` / `showMessageBox`，不修改生产代码。
 *
 * 调用方按用例设置返回值：固定路径、取消，或一组按顺序消费的响应。
 * 每次安装都会清空调用记录；保存框的 `title` / `defaultPath` 可供断言。
 */

export interface SaveDialogResponse {
  canceled: boolean
  filePath?: string
}

export interface OpenDialogResponse {
  canceled: boolean
  filePaths?: string[]
}

export interface MessageBoxResponse {
  response: number
  checkboxChecked: boolean
}

export interface DialogStubsConfig {
  save?: SaveDialogResponse | SaveDialogResponse[]
  open?: OpenDialogResponse | OpenDialogResponse[]
  messageBox?: MessageBoxResponse
}

export interface DialogCallLog {
  save: Array<{ title: string; defaultPath: string }>
  open: Array<{ title: string; properties: string[] }>
  messageBox: Array<{ title: string; message: string }>
}

/** 覆写 main 进程的对话框；返回后即可点击触发。 */
export async function installDialogStubs(
  app: ElectronApplication,
  config: DialogStubsConfig = {},
): Promise<void> {
  await app.evaluate(({ dialog }, stubs) => {
    const log: DialogCallLog = { save: [], open: [], messageBox: [] }
    ;(globalThis as unknown as { __e2eDialogs: DialogCallLog }).__e2eDialogs = log

    const saveQueue = Array.isArray(stubs.save) ? [...stubs.save] : [stubs.save]
    const openQueue = Array.isArray(stubs.open) ? [...stubs.open] : [stubs.open]

    dialog.showSaveDialog = (async (options: { title: string; defaultPath?: string }) => {
      log.save.push({ title: options.title, defaultPath: options.defaultPath ?? '' })
      const next = saveQueue.length > 1 ? saveQueue.shift() : saveQueue[0]
      return next ?? { canceled: true }
    }) as typeof dialog.showSaveDialog

    dialog.showOpenDialog = (async (options: { title: string; properties?: string[] }) => {
      log.open.push({ title: options.title, properties: options.properties ?? [] })
      const next = openQueue.length > 1 ? openQueue.shift() : openQueue[0]
      return next ?? { canceled: true }
    }) as typeof dialog.showOpenDialog

    dialog.showMessageBox = (async () =>
      stubs.messageBox ?? { response: 0, checkboxChecked: false }) as typeof dialog.showMessageBox
  }, config)
}

/** 读取已发生的对话框调用（用于断言标题/默认文件名/取消路径）。 */
export async function readDialogLog(app: ElectronApplication): Promise<DialogCallLog> {
  return app.evaluate(() => {
    const log = (globalThis as unknown as { __e2eDialogs?: DialogCallLog }).__e2eDialogs
    return log ?? { save: [], open: [], messageBox: [] }
  })
}
