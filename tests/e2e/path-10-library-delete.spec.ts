import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { configureSettings, expect, listStories, seedStoryViaIpc, test } from './fixtures'
import {
  backToLibrary,
  expectImportDone,
  exportLibrary,
  exportPathIn,
  importLibrary,
  openSettings,
} from './archive'
import { readManifestJson, readZipEntries } from './zip'

/**
 * 路径 10（v1.1 11 号票）：书架删除。
 *
 * 覆盖卡片右上角删除入口的键盘可达与 hover 显现、二次确认（默认焦点在
 * 「取消」、Esc 与点遮罩取消）、成功后的书架重取与空态/计数/焦点、
 * 失败时卡片保留与内联错误、删除后导出不含该篇、旧备份包导入恢复，
 * 以及阅读器/创作台没有删除入口。
 */

/** 创作台往返一次，让书架按现有刷新信号重新拉取。 */
async function refreshLibrary(page: Page): Promise<void> {
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('library-view')).toBeVisible()
}

function deleteButton(page: Page, title: string) {
  return page.getByRole('button', { name: `删除《${title}》` })
}

function confirmPanel(page: Page) {
  return page.getByTestId('delete-confirm')
}

test('路径 10a：删除按钮键盘可达、确认框默认取消焦点、Esc/遮罩取消、成功空态与焦点', async ({
  harness,
}) => {
  const { page, stub, userDataDir } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })

  const first = await seedStoryViaIpc(page)
  const second = await seedStoryViaIpc(page)
  await refreshLibrary(page)
  await expect(page.getByTestId('story-card')).toHaveCount(2)
  await expect(page.getByTestId('library-view')).toContainText('2 篇故事')

  // 删除入口：与打开卡片的主按钮是兄弟节点，不嵌套、不打开故事。
  const card = page.getByTestId('story-card').filter({ hasText: first.title })
  const remove = deleteButton(page, first.title)
  await expect(remove).toHaveAttribute('aria-label', `删除《${first.title}》`)
  // 删除按钮是主按钮的兄弟节点：不在 story-card（主按钮）内部。
  await expect(page.getByTestId('story-card').getByTestId('story-delete')).toHaveCount(0)

  // hover 前隐藏，hover 后显现；键盘聚焦也能显现（focus-within）。
  await expect
    .poll(async () => remove.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('0')
  await card.hover()
  await expect
    .poll(async () => remove.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('1')
  await remove.focus()
  await expect(remove).toBeFocused()
  await expect
    .poll(async () => remove.evaluate((element) => getComputedStyle(element).opacity))
    .toBe('1')

  // 点击只弹确认，不进入阅读器。
  await remove.click()
  const panel = confirmPanel(page)
  await expect(panel).toBeVisible()
  await expect(panel).toContainText(`删除《${first.title}》？`)
  await expect(panel).toContainText('删除后不可恢复，插图会一并删除。')
  await expect(panel).toContainText(`${first.wordCount} 字`)
  await expect(panel).toContainText(/\d{4}-\d{2}-\d{2}/)
  await expect(page.getByTestId('library-view')).toBeVisible()
  await expect(page.getByTestId('reader-view')).toHaveCount(0)
  // 默认焦点在「取消」。
  await expect(page.getByTestId('delete-cancel')).toBeFocused()

  // Esc 取消：不删、书架不变。
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('story-card')).toHaveCount(2)
  expect((await listStories(page)).map((story) => story.id).sort()).toEqual(
    [first.id, second.id].sort(),
  )

  // 点遮罩取消。
  await remove.click()
  await expect(panel).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('story-card')).toHaveCount(2)

  // 取消按钮取消。
  await remove.click()
  await expect(panel).toBeVisible()
  await page.getByTestId('delete-cancel').click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('story-card')).toHaveCount(2)

  // 确认删除：不乐观删除，按刷新信号重新拉取；焦点回到书架标题。
  await remove.click()
  await page.getByTestId('delete-confirm-button').click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await expect(page.getByTestId('library-view')).toContainText('1 篇故事')
  await expect(page.getByTestId('library-title')).toBeFocused()
  expect((await listStories(page)).map((story) => story.id)).toEqual([second.id])
  expect(existsSync(path.join(userDataDir, 'illustrations', first.id))).toBe(false)
  expect(existsSync(path.join(userDataDir, 'illustrations', second.id))).toBe(true)

  // 删最后一篇：既有「书架为空」空态，计数归零，焦点回主按钮。
  await deleteButton(page, second.title).click()
  await page.getByTestId('delete-confirm-button').click()
  await expect(page.getByTestId('empty-library')).toBeVisible()
  await expect(page.getByTestId('library-view')).toContainText('0 篇故事')
  await expect(page.getByTestId('write-first-story')).toBeFocused()
  expect(await listStories(page)).toEqual([])
})

test('路径 10b：删除失败时卡片保留并显示内联安全错误', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })

  const story = await seedStoryViaIpc(page)
  await refreshLibrary(page)
  await expect(page.getByTestId('story-card')).toHaveCount(1)

  // 制造竞态：卡片还在界面上，但故事行已被别处删除。
  const direct = await page.evaluate(async (storyId) => {
    const api = (
      window as unknown as { storiette: { deleteStory(input: unknown): Promise<unknown> } }
    ).storiette
    return (await api.deleteStory({ storyId })) as { ok: boolean; error?: { code?: string } }
  }, story.id)
  expect(direct.ok).toBe(true)

  await deleteButton(page, story.title).click()
  await page.getByTestId('delete-confirm-button').click()

  const inline = page.getByTestId('delete-error')
  await expect(inline).toBeVisible()
  await expect(inline).toContainText('删除没有完成')
  await expect(inline).toContainText('故事仍在书架上')
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await expect(page.getByTestId('empty-library')).toHaveCount(0)
  await expect(page.getByTestId('delete-confirm')).toHaveCount(0)
})

test('路径 10c：筛选下删到无结果显示既有「筛选无结果」空态与 0 计数', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })

  const story = await seedStoryViaIpc(page)
  await refreshLibrary(page)
  await page.locator(`[data-testid="tag-chip"][data-tag="${story.mainTag}"]`).click()
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await expect(page.getByTestId('library-view')).toContainText('1 篇故事')

  await deleteButton(page, story.title).click()
  await page.getByTestId('delete-confirm-button').click()

  await expect(page.getByTestId('empty-filter')).toBeVisible()
  await expect(page.getByTestId('empty-filter')).toContainText(
    `没有主题为「${story.mainTag}」的故事`,
  )
  await expect(page.getByTestId('empty-library')).toHaveCount(0)
  await expect(page.getByTestId('library-view')).toContainText('0 篇故事')
  await expect(page.getByTestId('library-title')).toBeFocused()

  await page.getByTestId('clear-filter').click()
  await expect(page.getByTestId('empty-library')).toBeVisible()
  expect(await listStories(page)).toEqual([])
})

test('路径 10d：删除后导出不含该篇、旧包导入恢复，阅读器/创作台无删除入口', async ({ harness }) => {
  const { app, page, stub, tmpDir } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })

  const story = await seedStoryViaIpc(page)
  await refreshLibrary(page)
  const beforePath = exportPathIn(tmpDir, 'before-delete.zip')
  await openSettings(page)
  await exportLibrary(app, page, beforePath)
  const beforeManifest = (await readManifestJson(beforePath)) as {
    stories: Array<{ id: string }>
  }
  expect(beforeManifest.stories.map((entry) => entry.id)).toEqual([story.id])

  await backToLibrary(page)
  await deleteButton(page, story.title).click()
  await page.getByTestId('delete-confirm-button').click()
  await expect(page.getByTestId('empty-library')).toBeVisible()

  // 删除后导出：manifest 不含该篇，ZIP 只剩 manifest。
  const afterPath = exportPathIn(tmpDir, 'after-delete.zip')
  await openSettings(page)
  await exportLibrary(app, page, afterPath)
  const afterManifest = (await readManifestJson(afterPath)) as {
    format_version: number
    stories: Array<{ id: string }>
  }
  expect(afterManifest.format_version).toBe(1)
  expect(afterManifest.stories).toEqual([])
  expect((await readZipEntries(afterPath)).map((entry) => entry.name)).toEqual(['manifest.json'])

  // 备份恢复语义：旧包重新导入，已删故事被恢复。
  await importLibrary(app, page, beforePath)
  await expectImportDone(page, '导入 1 篇 · 跳过 0 篇 · 失败 0 篇')
  await backToLibrary(page)
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  expect((await listStories(page)).map((entry) => entry.id)).toEqual([story.id])

  // 阅读器没有删除入口。
  await page.getByTestId('story-card').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.getByRole('button', { name: /^删除《/ })).toHaveCount(0)
  await page.getByTestId('reader-back').click()

  // 创作台没有删除入口。
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await expect(page.getByRole('button', { name: /^删除《/ })).toHaveCount(0)
})
