import { configureSettings, expect, seedStoryViaIpc, test } from './fixtures'

/**
 * 路径 4（spec E2E 冒烟 4）：书架卡片五字段（封面/标题/主辅标签/字数/日期）、
 * 主/辅标签筛选、筛选空态与清除。
 *
 * 库空态在路径 1 已覆盖（同一条「临时 userData → 空书架」入口），这里不重复。
 */
const TAG_CANDIDATES = ['好奇心', '机智', '幽默与顽皮', '亲情', '合作', '公平']

test('路径 4：书架卡片五字段与标签筛选空态', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })
  const story = await seedStoryViaIpc(page)

  // 创作台往返让书架重新拉取故事列表。
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await expect(page.getByTestId('empty-library')).toHaveCount(0)
  await expect(page.getByTestId('empty-filter')).toHaveCount(0)

  // 卡片五字段：封面、标题、主标签、辅标签、字数与日期。
  const card = page.getByTestId('story-card').first()
  const cover = card.getByRole('img', { name: `《${story.title}》封面` })
  await expect(cover).toBeVisible()
  await expect(cover).toHaveAttribute('src', /^storiette-image:\/\//)
  await expect(card.getByRole('heading', { name: story.title })).toBeVisible()
  await expect(card).toContainText(story.mainTag)
  for (const tag of story.subTags) {
    await expect(card).toContainText(tag)
  }
  await expect(card).toContainText(`${story.wordCount} 字`)
  await expect(card).toContainText(/\d{4}-\d{2}-\d{2}/)

  const chip = (tag: string): ReturnType<typeof page.locator> =>
    page.locator(`[data-testid="tag-chip"][data-tag="${tag}"]`)

  // 主标签筛选：仍显示这张卡片。
  await chip(story.mainTag).click()
  await expect(chip(story.mainTag)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('story-card')).toHaveCount(1)

  // 辅标签筛选：命中 JSON1 的 sub_tags。
  const subTag = story.subTags[0] ?? ''
  await chip(subTag).click()
  await expect(chip(subTag)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('story-card')).toHaveCount(1)

  // 不含该标签的主题 → 筛选空态；清除筛选恢复全部。
  const unknownTag =
    TAG_CANDIDATES.find((tag) => tag !== story.mainTag && !story.subTags.includes(tag)) ?? ''
  await chip(unknownTag).click()
  await expect(page.getByTestId('empty-filter')).toBeVisible()
  await expect(page.getByTestId('empty-filter')).toContainText(`没有主题为「${unknownTag}」的故事`)
  await expect(page.getByTestId('empty-filter')).toContainText('清除筛选')
  await expect(page.getByTestId('story-card')).toHaveCount(0)
  await expect(page.getByTestId('empty-library')).toHaveCount(0)

  await page.getByTestId('clear-filter').click()
  await expect(page.getByTestId('empty-filter')).toHaveCount(0)
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await expect(chip(unknownTag)).toHaveAttribute('aria-pressed', 'false')
})
