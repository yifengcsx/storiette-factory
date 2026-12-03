import {
  configureSettings,
  expect,
  installUiRecorder,
  readUiRecords,
  recordedPhases,
  recordedSlotSnapshots,
  test,
} from './fixtures'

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
