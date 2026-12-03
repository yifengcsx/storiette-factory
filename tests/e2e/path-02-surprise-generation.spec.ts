import { THEME_TAGS } from '../../src/core/rules/tags'
import { CHARACTER_POOL, OBJECT_POOL, SCENE_POOL } from '../../src/core/seed/pools'
import { countCjkHan } from '../../src/core/validation/cjk-count'
import {
  configureSettings,
  expect,
  installUiRecorder,
  readUiRecords,
  recordedPhases,
  recordedSlotSnapshots,
  test,
} from './fixtures'
import {
  EXPECTED_LONG_WORD_COUNT,
  EXPECTED_WORD_COUNT,
  LONG_PARAGRAPHS,
  SAMPLE_PARAGRAPHS,
  ageBandFromUserMessage,
  parseSeedFromUserMessage,
} from './story-fixture'

/**
 * 路径 2（spec E2E 冒烟 2）：选 6–7 → 随机惊喜 → 四阶段文案与插图槽位
 * 逐张 ready → 成品预览「已自动入库」→ 去阅读。
 *
 * stub 文本延迟 400ms 让「正在创作…」可见；首个图像任务先 RUNNING 再
 * SUCCEEDED（覆盖一次 3 秒轮询），第二个任务立即成功，便于观察「逐张 ready」。
 */
test('路径 2：随机惊喜生成四阶段、插图槽位与成品预览', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  stub.configure({ textDelayMs: 400, imagePollPlan: 'first-task-poll-once' })
  await installUiRecorder(page)

  // 书架 → 创作台：默认 6–7 保持选中，随机惊喜可用。
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-input')).toBeVisible()
  await expect(page.getByTestId('age-band').filter({ hasText: '6–7 岁' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByTestId('surprise-create').click()

  await expect(page.getByTestId('studio-generating')).toBeVisible()
  await expect(page.getByTestId('studio-phase')).toHaveText('正在创作…')

  // 成品预览（已自动入库）。
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('preview-auto-saved')).toContainText('已自动入库')

  const story = stub.stories[0]
  expect(story).toBeDefined()
  await expect(page.getByTestId('story-title')).toHaveText(story?.title ?? '')
  await expect(page.getByTestId('story-paragraph')).toHaveCount(9)
  await expect(page.getByTestId('story-image')).toHaveCount(2)

  const imageSources = await page
    .getByTestId('story-image')
    .evaluateAll((images) => images.map((image) => image.getAttribute('src') ?? ''))
  expect(imageSources.every((src) => src.startsWith('storiette-image://'))).toBe(true)

  // 阶段文案顺序：创作 → 自检 → 插图；成品预览就是 done 的外部表现。
  const records = await readUiRecords(page)
  const phases = recordedPhases(records)
  expect(phases).toContain('正在创作…')
  expect(phases).toContain('正在自检…')
  expect(phases).toContain('正在画插图…')
  expect(phases.indexOf('正在创作…')).toBeLessThan(phases.indexOf('正在自检…'))
  expect(phases.indexOf('正在自检…')).toBeLessThan(phases.indexOf('正在画插图…'))

  // 插图槽位逐张 ready：两个场景都经历生成中，最终各自完成；
  // 至少一个快照里一张 ready 时另一张尚未 ready（轮询任务更慢）。
  const slotSnapshots = recordedSlotSnapshots(records)
  expect(slotSnapshots.length).toBeGreaterThan(0)
  const finalSnapshot = slotSnapshots[slotSnapshots.length - 1] ?? []
  expect([...finalSnapshot].sort()).toEqual(['0:ready', '1:ready'])
  expect(slotSnapshots.some((snapshot) => snapshot.includes('0:generating'))).toBe(true)
  expect(slotSnapshots.some((snapshot) => snapshot.includes('1:generating'))).toBe(true)
  expect(
    slotSnapshots.some(
      (snapshot) =>
        snapshot.some((slot) => slot.endsWith(':ready')) &&
        snapshot.some((slot) => !slot.endsWith(':ready')),
    ),
  ).toBe(true)

  // 调用形状：一次文本（零重写）、两张图提交、至少一次 RUNNING 轮询、两次下载。
  expect(stub.textRequests).toHaveLength(1)
  expect(stub.textRequests[0]?.isStoryRequest).toBe(true)
  expect(stub.imageSubmits).toHaveLength(2)
  expect(stub.imageSubmits.every((submit) => submit.size === '2048*1536')).toBe(true)
  expect(stub.taskPolls.some((poll) => poll.status === 'RUNNING')).toBe(true)
  expect(stub.imageDownloads).toHaveLength(2)

  // 去阅读。
  await page.getByTestId('open-reader').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.getByRole('heading', { name: story?.title ?? '' })).toBeVisible()
})

/**
 * v1.1 票 15：创作台只提供三个新年龄带，默认 6–7 且不跨视图记忆；
 * 8–9 与 10–12 的用户消息携带对应标签与合法种子，10–12 用满足
 * 500–900 CJK 字硬边界的加长夹具（不发起真实 AI）。
 */
test('路径 2b：8–9 与 10–12 的年龄带选择、生成输入与加长夹具', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-input')).toBeVisible()

  // 只提供三个新带，旧 8–10 不出现在选择器。
  await expect(page.getByTestId('age-band')).toHaveCount(3)
  await expect(page.getByTestId('age-band').filter({ hasText: '8–10 岁' })).toHaveCount(0)

  // 切到 8–9 后离开再进入：恢复默认 6–7，不记忆上次选择。
  await page.getByTestId('age-band').filter({ hasText: '8–9 岁' }).click()
  await expect(page.getByTestId('age-band').filter({ hasText: '8–9 岁' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByTestId('studio-back').click()
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('age-band').filter({ hasText: '6–7 岁' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // 8–9：用户消息带对应标签，种子四项均来自合法池，主标签不主动抽偏难项。
  await page.getByTestId('age-band').filter({ hasText: '8–9 岁' }).click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('story-title')).toBeVisible()

  const firstRequest = stub.textRequests[0]
  const firstMessage = firstRequest?.userMessage ?? ''
  expect(ageBandFromUserMessage(firstMessage)).toBe('8-9')
  // v1.1 系统提示词随请求下发，不再有全局 300–800 硬边界。
  expect(firstRequest?.systemMessage).toContain('为 6–12 岁')
  expect(firstRequest?.systemMessage).toContain('【七之一、分带附款】')
  expect(firstRequest?.systemMessage).toContain('8–9 岁：目标 400–600 字，硬边界 300–650 字')
  expect(firstRequest?.systemMessage).not.toContain('300–800')
  const seed = parseSeedFromUserMessage(firstMessage)
  expect(seed).not.toBeNull()
  expect(THEME_TAGS.map((tag) => tag.name)).toContain(seed?.mainTag ?? '')
  expect(CHARACTER_POOL).toContain(seed?.character ?? '')
  expect(SCENE_POOL).toContain(seed?.scene ?? '')
  expect(OBJECT_POOL).toContain(seed?.object ?? '')
  expect(['失去', '身份与归属']).not.toContain(seed?.mainTag ?? '')

  // 8–9 仍用 381 字样张（落在 300–650 硬边界内）。
  const shortStory = stub.stories[0]
  expect(shortStory?.paragraphs).toEqual([...SAMPLE_PARAGRAPHS])
  expect(countCjkHan(shortStory?.paragraphs.join('') ?? '')).toBe(EXPECTED_WORD_COUNT)

  // 10–12：用户消息带 10–12 标签，stub 返回 531 字加长夹具并通过硬校验。
  await page.getByTestId('back-to-input').click()
  await page.getByTestId('age-band').filter({ hasText: '10–12 岁' }).click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('story-title')).toBeVisible()

  const secondRequest = stub.textRequests[1]
  const secondMessage = secondRequest?.userMessage ?? ''
  expect(ageBandFromUserMessage(secondMessage)).toBe('10-12')
  expect(secondRequest?.systemMessage).toContain('10–12 岁：目标 600–850 字，硬边界 500–900 字')
  const longSeed = parseSeedFromUserMessage(secondMessage)
  expect(THEME_TAGS.map((tag) => tag.name)).toContain(longSeed?.mainTag ?? '')
  expect(CHARACTER_POOL).toContain(longSeed?.character ?? '')
  expect(SCENE_POOL).toContain(longSeed?.scene ?? '')
  expect(OBJECT_POOL).toContain(longSeed?.object ?? '')

  const longStory = stub.stories[1]
  expect(longStory?.paragraphs).toEqual([...LONG_PARAGRAPHS])
  expect(countCjkHan(longStory?.paragraphs.join('') ?? '')).toBe(EXPECTED_LONG_WORD_COUNT)
  expect(stub.textRequests).toHaveLength(2)
})
