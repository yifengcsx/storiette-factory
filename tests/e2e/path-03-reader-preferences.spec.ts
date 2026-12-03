import { configureSettings, expect, getReaderSettings, seedStoryViaIpc, test } from './fixtures'

/**
 * 路径 3（spec E2E 冒烟 3）：阅读器切拼音、字号、夜间 → 返回书架 →
 * 同一 app 实例内重进，偏好恢复。
 *
 * 偏好恢复依赖 DB 持久化；这里不重启 app，只验证「返回再进入」读回设置，
 * 与此前冒烟脚本的恢复口径一致。
 */
test('路径 3：拼音/字号/夜间切换生效并在重进后恢复', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })
  const story = await seedStoryViaIpc(page)

  // 通过「创作台往返」让书架重新拉取 IPC 种子故事（不重启 app）。
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('story-card')).toHaveCount(1)

  await page.getByTestId('story-card').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.getByRole('heading', { name: story.title })).toBeVisible()

  // 默认：拼音开、字号中、夜间关；拼音以 ruby/rt 呈现。
  await expect(page.getByTestId('reader-pinyin')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('reader-size-m')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('reader-night')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('rt').first()).toBeVisible()

  // 切拼音关、字号小、夜间开。
  await page.getByTestId('reader-pinyin').click()
  await expect(page.getByTestId('reader-pinyin')).toHaveAttribute('aria-pressed', 'false')
  await page.getByTestId('reader-size-s').click()
  await expect(page.getByTestId('reader-size-s')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('reader-night').click()
  await expect(page.getByTestId('reader-night')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('reader-view')).toHaveAttribute('data-font-size', 's')
  await expect(page.locator('rt').first()).toBeHidden()

  await expect
    .poll(() => getReaderSettings(page))
    .toEqual({ fontSize: 's', nightMode: true, pinyinVisible: false })

  // 返回书架再重进：三项偏好恢复。
  await page.getByTestId('reader-back').click()
  await expect(page.getByTestId('library-view')).toBeVisible()
  await page.getByTestId('story-card').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.getByTestId('reader-pinyin')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('reader-size-s')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('reader-night')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('reader-view')).toHaveAttribute('data-font-size', 's')
  await expect(page.locator('rt').first()).toBeHidden()
})
