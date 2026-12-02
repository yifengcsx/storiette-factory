import { configureSettings, expect, test } from './fixtures'
import { REGENERATED_TITLE } from './story-fixture'

/**
 * 路径 6（spec E2E 冒烟 6）：成品预览 → 换一篇 → 新旧两篇都在书架；
 * stub 捕获的换一篇用户消息含最近 5 篇避免清单（字段正确、最多 5 条）。
 *
 * 避免清单取 `created_at DESC` 的最近 5 篇；本用例只有刚保存的当前篇，
 * 因此恰好 1 条，且字段来自 stub 第一次返回的故事。
 */
interface AvoidEntry {
  title: string
  oneLiner: string
  mainTag: string
  endingForm: string
}

function parseAvoidList(userMessage: string): AvoidEntry[] {
  const section = userMessage.split('避免清单')[1] ?? ''
  const entries: AvoidEntry[] = []
  const linePattern = /^\d+\. 《(.+?)》｜(.+?)｜主标签：(.+?)｜结局：(.+)$/
  for (const line of section.split('\n')) {
    const match = linePattern.exec(line.trim())
    if (match !== null) {
      entries.push({
        title: match[1] ?? '',
        oneLiner: match[2] ?? '',
        mainTag: match[3] ?? '',
        endingForm: match[4] ?? '',
      })
    }
  }
  return entries
}

test('路径 6：换一篇后新旧两篇都在书架且请求带避免清单', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })

  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-input')).toBeVisible()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })

  const firstStory = stub.stories[0]
  expect(firstStory).toBeDefined()
  await expect(page.getByTestId('story-title')).toHaveText(firstStory?.title ?? '')

  // 换一篇：沿用随机惊喜模式，避免清单包含刚入库的当前篇。
  // 出现场到成品可能只有几十毫秒（stub 立即成功），直接等新标题出现，
  // 不把「正在创作…」这一瞬态当作本路径的断言对象（四阶段在路径 2 锁定）。
  await page.getByTestId('regenerate').click()
  await expect(page.getByTestId('story-title')).toHaveText(REGENERATED_TITLE, { timeout: 60_000 })

  const secondStory = stub.stories[1]
  expect(secondStory).toBeDefined()
  expect(secondStory?.title).toBe(REGENERATED_TITLE)
  expect(secondStory?.title).not.toBe(firstStory?.title)

  // 文本请求恰两次：一次原创、一次换一篇；换一篇请求带避免清单。
  expect(stub.textRequests).toHaveLength(2)
  const regenerateMessage = stub.textRequests[1]?.userMessage ?? ''
  expect(regenerateMessage).toContain('模式：换一篇（随机惊喜）')
  expect(regenerateMessage).toContain('避免清单')

  const avoidEntries = parseAvoidList(regenerateMessage)
  expect(avoidEntries.length).toBeLessThanOrEqual(5)
  expect(avoidEntries).toHaveLength(1)
  expect(avoidEntries[0]).toEqual({
    title: firstStory?.title ?? '',
    oneLiner: firstStory?.one_liner ?? '',
    mainTag: firstStory?.main_tag ?? '',
    endingForm: firstStory?.ending_form ?? '',
  })

  // 返回书架：新旧两篇都在，且没有重复保存。
  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('library-view')).toBeVisible()
  await expect(page.getByTestId('story-card')).toHaveCount(2)
  await expect(
    page.getByTestId('story-card').filter({ hasText: firstStory?.title ?? '' }),
  ).toHaveCount(1)
  await expect(
    page.getByTestId('story-card').filter({ hasText: secondStory?.title ?? '' }),
  ).toHaveCount(1)
})
