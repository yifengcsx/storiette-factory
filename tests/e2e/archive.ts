import { access } from 'node:fs/promises'
import path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { installDialogStubs, readDialogLog, type DialogCallLog } from './dialog-stubs'
import { expect } from './fixtures'

/**
 * 路径 7 的界面操作（32 号票）：设置页 → 数据管理 → 导出/导入。
 *
 * 保存/打开对话框一律用 26 号票的 main 侧桩，从界面点按钮触发真实 IPC；
 * 断言只看可观察结果（对话框参数、状态文案、书架）。
 */

export async function openSettings(page: Page): Promise<void> {
  await page.getByTestId('library-settings').click()
  await expect(page.getByTestId('settings-view')).toBeVisible()
  await expect(page.getByTestId('settings-data-section')).toBeVisible()
}

export async function backToLibrary(page: Page): Promise<void> {
  await page.getByTestId('settings-back').click()
  await expect(page.getByTestId('library-view')).toBeVisible()
}

/** 从设置页导出到固定路径；返回保存框调用记录。 */
export async function exportLibrary(
  app: ElectronApplication,
  page: Page,
  targetPath: string,
): Promise<DialogCallLog> {
  await installDialogStubs(app, { save: { canceled: false, filePath: targetPath } })
  await page.getByTestId('settings-export').click()
  const status = page.getByTestId('settings-archive-status')
  await expect(status).toHaveAttribute('data-tone', 'success', { timeout: 30_000 })
  await expect(status).toContainText('导出完成')
  if (!(await pathExists(targetPath))) {
    throw new Error(`导出文件未生成：${targetPath}`)
  }
  return readDialogLog(app)
}

/** 从设置页导入固定 ZIP；返回状态文案。 */
export async function importLibrary(
  app: ElectronApplication,
  page: Page,
  zipPath: string,
): Promise<void> {
  await installDialogStubs(app, { open: { canceled: false, filePaths: [zipPath] } })
  await page.getByTestId('settings-import').click()
}

/** 等待导入成功反馈（data-tone=success）并返回计数行。 */
export async function expectImportDone(page: Page, expectedCounts: string): Promise<void> {
  const status = page.getByTestId('settings-archive-status')
  await expect(status).toHaveAttribute('data-tone', 'success', { timeout: 30_000 })
  await expect(status).toContainText('导入完成')
  await expect(status).toContainText(expectedCounts)
}

/** 等待导入失败反馈；返回状态文本。 */
export async function expectImportError(page: Page, expectedText: string): Promise<void> {
  const status = page.getByTestId('settings-archive-status')
  await expect(status).toHaveAttribute('data-tone', 'error', { timeout: 30_000 })
  await expect(status).toContainText('导入失败')
  await expect(status).toContainText(expectedText)
}

export interface ImportIpcResult {
  ok: boolean
  code?: string
  message?: string
}

/**
 * 直接经公开 IPC 触发一次导入（对话框桩仍生效），用于断言错误码。
 * 界面按设计不回显错误码，只展示脱敏中文消息；错误码是 spec 的对外契约。
 */
export async function importLibraryViaIpc(page: Page): Promise<ImportIpcResult> {
  return page.evaluate(async () => {
    const api = (window as unknown as { storiette: { importLibrary(): Promise<unknown> } })
      .storiette
    const result = (await api.importLibrary()) as {
      ok: boolean
      error?: { code?: string; message?: string }
    }
    return result.ok
      ? { ok: true }
      : { ok: false, code: result.error?.code, message: result.error?.message }
  })
}

/** 导入后展开警告列表（若有），返回全部警告文本。 */
export async function readImportWarnings(page: Page): Promise<string[]> {
  const details = page.getByTestId('settings-import-warnings')
  await expect(details).toBeVisible()
  const items = details.locator('li')
  return items.allTextContents()
}

export function exportPathIn(tmpDir: string, name = 'library-export.zip'): string {
  return path.join(tmpDir, name)
}

async function pathExists(target: string): Promise<boolean> {
  const { access } = await import('node:fs/promises')
  return access(target).then(
    () => true,
    () => false,
  )
}
