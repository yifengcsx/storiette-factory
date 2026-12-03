import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { installDialogStubs, readDialogLog } from './dialog-stubs'
import { configureSettings, expect, seedStoryViaIpc, test } from './fixtures'
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  analyzePdf,
  compactAllText,
  marginBandText,
  pinyinHits,
} from './pdf'
import { EXPECTED_PINYIN_SYLLABLE } from './story-fixture'

/**
 * 路径 5（spec E2E 冒烟 5）：阅读器打印 → 保留拼音 → 导出 PDF（保存框桩到
 * 临时路径）→ pdfjs 断言页尺寸/页数/页眉页脚/拼音；关拼音重跑；取消保存框
 * 不写文件。
 *
 * 页数为该 fixture 在本环境（macOS 楷体可用）的精确基线：拼音开/关均为 2 页。
 * 已知限制（spec §8.3）：非 macOS 缺楷体时字体回退会改变断行与页数；换平台
 * 需重新实测基线，而不是放宽断言。
 */
test('路径 5：导出 PDF 的页尺寸、页眉页脚与拼音开关', async ({ harness }) => {
  const { app, page, stub, tmpDir } = harness

  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })
  const story = await seedStoryViaIpc(page)

  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await page.getByTestId('story-card').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.getByTestId('reader-pinyin')).toHaveAttribute('aria-pressed', 'true')

  const printDialog = page.getByRole('dialog', { name: '打印' })
  const pinyinCheckbox = printDialog.getByRole('checkbox', { name: '保留拼音' })
  const exportButton = printDialog.getByRole('button', { name: '导出 PDF' })

  // 第一轮：保留拼音。
  const pinyinPath = path.join(tmpDir, 'out-pinyin.pdf')
  await installDialogStubs(app, { save: { canceled: false, filePath: pinyinPath } })
  await page.getByTestId('reader-print').click()
  await expect(printDialog).toBeVisible()
  await expect(pinyinCheckbox).toBeChecked()
  await exportButton.click()
  await expect(printDialog).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => fileHasBytes(pinyinPath)).toBe(true)

  const pinyinLog = await readDialogLog(app)
  expect(pinyinLog.save).toHaveLength(1)
  expect(pinyinLog.save[0]?.title).toBe('导出 PDF')
  expect(pinyinLog.save[0]?.defaultPath.toLowerCase().endsWith('.pdf')).toBe(true)

  const pinyinPdf = await analyzePdf(pinyinPath)
  expect(Math.abs(pinyinPdf.widthPt - A4_WIDTH_PT)).toBeLessThanOrEqual(1)
  expect(Math.abs(pinyinPdf.heightPt - A4_HEIGHT_PT)).toBeLessThanOrEqual(1)
  // 本环境精确基线（共 2 页）；平台字体差异见文件头注释。
  expect(pinyinPdf.pageCount).toBe(2)
  expect(compactAllText(pinyinPdf)).toContain(story.title)

  // 页脚逐页「第 N 页 / 共 M 页」；第 2 页起有页眉《标题》与品牌。
  for (const pdfPage of pinyinPdf.pages) {
    expect(marginBandText(pdfPage, 'bottom')).toMatch(
      new RegExp(`第${pdfPage.pageNumber}页/共${pinyinPdf.pageCount}页`),
    )
  }
  expect(marginBandText(pinyinPdf.pages[0]!, 'top')).not.toContain(story.title)
  expect(marginBandText(pinyinPdf.pages[1]!, 'top')).toContain(`《${story.title}》`)
  expect(marginBandText(pinyinPdf.pages[1]!, 'top')).toContain('小故事工坊')

  const pinyin = pinyinHits(pinyinPdf)
  expect(pinyin.length).toBeGreaterThan(0)
  expect(pinyin.some((hit) => hit.includes(EXPECTED_PINYIN_SYLLABLE))).toBe(true)

  // 第二轮：关拼音（弹层复选框取消），零拼音命中。
  const plainPath = path.join(tmpDir, 'out-no-pinyin.pdf')
  await installDialogStubs(app, { save: { canceled: false, filePath: plainPath } })
  await page.getByTestId('reader-print').click()
  await expect(printDialog).toBeVisible()
  await expect(pinyinCheckbox).toBeChecked()
  await pinyinCheckbox.uncheck()
  await expect(pinyinCheckbox).not.toBeChecked()
  await exportButton.click()
  await expect(printDialog).toBeHidden({ timeout: 60_000 })
  await expect.poll(() => fileHasBytes(plainPath)).toBe(true)

  const plainPdf = await analyzePdf(plainPath)
  // 关拼音同样是精确基线（共 2 页）；平台字体差异见文件头注释。
  expect(plainPdf.pageCount).toBe(2)
  expect(pinyinHits(plainPdf)).toHaveLength(0)
  expect(compactAllText(plainPdf)).toContain(story.title)

  // 第三轮：取消保存框，不写文件。
  const cancelledPath = path.join(tmpDir, 'out-cancelled.pdf')
  await installDialogStubs(app, { save: { canceled: true } })
  await page.getByTestId('reader-print').click()
  await expect(printDialog).toBeVisible()
  await exportButton.click()
  await expect(printDialog).toBeHidden({ timeout: 60_000 })
  expect(existsSync(cancelledPath)).toBe(false)
  const cancelLog = await readDialogLog(app)
  expect(cancelLog.save).toHaveLength(1)
  expect(cancelLog.save[0]?.title).toBe('导出 PDF')
})

function fileHasBytes(filePath: string): boolean {
  return existsSync(filePath) && statSync(filePath).size > 0
}
