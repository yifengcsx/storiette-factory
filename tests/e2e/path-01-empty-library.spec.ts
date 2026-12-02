import { existsSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from './fixtures'

/**
 * 路径 1（spec E2E 冒烟 1）：临时 userData 启动 → 空书架空态 →
 * 「写第一篇故事」→ 创作台输入态。
 *
 * 同时验证启动隔离：`app.getPath('userData')` 指向本次临时目录，
 * `library.db` 只在临时目录里创建。
 */
test('路径 1：临时 userData 启动进入空书架并写第一篇故事', async ({ harness }) => {
  const { app, page, userDataDir } = harness

  await expect(page.getByTestId('library-view')).toBeVisible()
  await expect(page.getByTestId('empty-library')).toBeVisible()
  await expect(page.getByTestId('empty-library')).toContainText('书架还空着')
  await expect(page.getByTestId('empty-library')).toContainText('写第一篇故事')

  const resolvedUserData = await app.evaluate(({ app: electronApp }) =>
    electronApp.getPath('userData'),
  )
  expect(path.resolve(resolvedUserData)).toBe(path.resolve(userDataDir))
  await expect.poll(() => existsSync(path.join(userDataDir, 'library.db'))).toBe(true)
  expect(existsSync(path.join(process.env.HOME ?? '', 'library.db'))).toBe(false)

  await page.getByTestId('write-first-story').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await expect(page.getByTestId('studio-input')).toBeVisible()
  await expect(page.getByTestId('surprise-create')).toBeEnabled()
  await expect(page.getByTestId('inspiration-create')).toBeDisabled()

  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('empty-library')).toBeVisible()
})
