import path from 'node:path'
import { configureSettings, countFiles, expect, listStories, test } from './fixtures'
import { SCENE_MARKERS } from './story-fixture'

/**
 * 路径 8（spec E2E 冒烟 8、覆盖矩阵 B 的失败/取消/跳过）：失败与恢复。
 *
 * 文本用 stub 的故事请求行为队列制造「校验失败两次」「HTTP 失败」；图像用
 * 场景描述片段匹配注入提交失败与挂起任务。跳过需要至少 3 张插图（有第三张
 * 未决时才能跳过已连续失败 2 次的场景），因此这一路径用三场景夹具。
 *
 * 覆盖说明：最后一张未决且无 ready 时「不显示跳过」的 UI 约束在端到端不可达
 * （跳过倒数第二张会使全部场景已决、ready=0，会话立即失败、界面进入失败态）；
 * 该纯函数规则由 28 号票 `studio-state.test.ts` 的 canSkipIllustration 覆盖。
 */
test('路径 8a：文本连续校验失败 → 阶段「校验」、可重试、无故事行', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({
    storyTextPlan: ['invalid-json', 'invalid-json', 'ok'],
    imagePollPlan: 'all-immediate',
  })

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()

  await expect(page.getByTestId('studio-failed')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('failure-stage')).toHaveText('校验')
  await expect(page.getByTestId('failure-reason')).toHaveText('校验未通过')
  await expect(page.getByTestId('failure-elapsed')).toContainText('秒')
  await expect(page.getByTestId('failure-message')).not.toHaveText('')
  await expect(page.getByTestId('retry-generation')).toBeEnabled()
  await expect(page.getByTestId('edit-inspiration')).toBeEnabled()

  // 首次生成恰好两次文本调用（一次原文 + 一次自动重写），图像零调用。
  expect(stub.textRequests).toHaveLength(2)
  expect(stub.textRequests.every((request) => request.isStoryRequest)).toBe(true)
  expect(stub.imageSubmits).toHaveLength(0)
  expect(await listStories(page)).toHaveLength(0)

  // 重试可用：第三次返回合法 JSON，走完插图并入库。
  await page.getByTestId('retry-generation').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  expect(stub.textRequests).toHaveLength(3)
  expect(stub.imageSubmits).toHaveLength(2)
  expect(await listStories(page)).toHaveLength(1)
})

test('路径 8b：文本 HTTP 失败 → 阶段「文本」、图像零调用、无故事行', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ storyTextPlan: ['http-500'], imagePollPlan: 'all-immediate' })

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()

  await expect(page.getByTestId('studio-failed')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('failure-stage')).toHaveText('文本')
  await expect(page.getByTestId('failure-reason')).toHaveText('其他问题')
  await expect(page.getByTestId('failure-elapsed')).toContainText('秒')
  await expect(page.getByTestId('failure-message')).not.toHaveText('')
  await expect(page.getByTestId('retry-generation')).toBeEnabled()

  expect(stub.textRequests).toHaveLength(1)
  expect(stub.imageSubmits).toHaveLength(0)
  expect(await listStories(page)).toHaveLength(0)
})

test('路径 8c：插图首次失败显示重试、二次失败显示跳过，跳过一篇仍入库', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({
    storySceneCount: 3,
    imagePollPlan: 'all-immediate',
    imageFailures: [
      // 首次提交失败 1 次 + 手动重试重新提交失败 1 次；core 不再额外回退提交，
      // 因此每张只需吸收 2 次失败即可停在 attempt 2 failed。
      { promptIncludes: SCENE_MARKERS.first, times: 2 },
      { promptIncludes: SCENE_MARKERS.second, times: 2 },
    ],
    // 第三张一直未决，给前两张留出重试/跳过的操作窗口。
    imageHold: [SCENE_MARKERS.third],
  })

  const slot = (scene: number) =>
    page.locator(`[data-testid="illustration-slot"][data-scene="${scene}"]`)

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-phase')).toHaveText('正在画插图…', { timeout: 60_000 })
  await expect(page.getByTestId('illustration-slot')).toHaveCount(3)

  // 第一轮：前两张失败（attempt 1）→ 只有重试，没有跳过。
  await expect(slot(0)).toHaveAttribute('data-status', 'failed', { timeout: 30_000 })
  await expect(slot(1)).toHaveAttribute('data-status', 'failed')
  await expect(slot(2)).toHaveAttribute('data-status', 'generating')
  await expect(page.getByTestId('slot-retry')).toHaveCount(2)
  await expect(page.getByTestId('slot-skip')).toHaveCount(0)

  // 第二张连续失败 2 次 → 出现跳过；未到 2 次的场景不显示跳过。
  await slot(0).getByTestId('slot-retry').click()
  await expect(slot(0)).toHaveAttribute('data-attempt', '2', { timeout: 30_000 })
  await expect(slot(0)).toHaveAttribute('data-status', 'failed')
  await expect(slot(0).getByTestId('slot-skip')).toBeVisible()
  await expect(slot(1).getByTestId('slot-skip')).toHaveCount(0)

  await slot(1).getByTestId('slot-retry').click()
  await expect(slot(1)).toHaveAttribute('data-attempt', '2', { timeout: 30_000 })
  await expect(slot(1)).toHaveAttribute('data-status', 'failed')
  await expect(slot(1).getByTestId('slot-skip')).toBeVisible()

  // 跳过第二张（此时第三张未决，会话继续），随后释放第三张 → 成品入库。
  await slot(1).getByTestId('slot-skip').click()
  await expect(slot(1)).toHaveAttribute('data-status', 'skipped')
  stub.configure({ imageHold: [] })

  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('skipped-note')).toContainText('1 张插图连续失败已跳过')
  await expect(page.getByTestId('story-image')).toHaveCount(1)

  const stories = await listStories(page)
  expect(stories).toHaveLength(1)
  expect(stub.imageAttempts.filter((attempt) => attempt.failed).length).toBeGreaterThanOrEqual(4)
})

test('路径 8d：取消后无故事行、临时目录清空、busy 释放可再次生成', async ({ harness }) => {
  const { page, stub, userDataDir } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate', imageHold: [SCENE_MARKERS.second] })

  const slot = (scene: number) =>
    page.locator(`[data-testid="illustration-slot"][data-scene="${scene}"]`)
  const generationsDir = path.join(userDataDir, 'tmp', 'generations')

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-phase')).toHaveText('正在画插图…', { timeout: 60_000 })
  await expect(slot(0)).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  await expect(slot(1)).toHaveAttribute('data-status', 'generating')
  await expect(page.getByTestId('slot-progress')).toHaveText('已完成 1/2 张')
  await expect(slot(0).getByTestId('slot-elapsed')).toContainText('本次用时')
  await expect(slot(1).getByTestId('slot-elapsed')).toContainText('已用')

  // 已有一张临时插图落盘；取消后应清空 tmp/generations。
  await expect.poll(() => countFiles(generationsDir), { timeout: 15_000 }).toBeGreaterThan(0)

  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('leave-confirm')).toBeVisible()
  await page.getByTestId('confirm-leave').click()
  await expect(page.getByTestId('library-view')).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => countFiles(generationsDir), { timeout: 15_000 }).toBe(0)
  expect(await listStories(page)).toHaveLength(0)

  // busy 已释放：同一 app 可立即再生成一篇并成功入库。
  stub.configure({ imageHold: [], imageFailures: [] })
  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  expect(await listStories(page)).toHaveLength(1)
})

test('路径 8e：文本等待满 60 秒显示安抚与本地计时（假时钟）', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  // 文本接口保持挂起 1.5 秒（主进程的真实计时，不受渲染层假时钟影响）。
  stub.configure({ textDelayMs: 1_500, imagePollPlan: 'all-immediate' })

  // 在界面开始计时的动作之前安装假时钟；之后的 Date.now 与 setInterval 可控。
  await page.clock.install({ time: new Date('2026-12-02T12:00:00.000Z') })

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()

  await expect(page.getByTestId('studio-generating')).toBeVisible()
  await expect(page.getByTestId('studio-summary')).toHaveText('6–7 岁 · 随机惊喜')
  await expect(page.getByTestId('studio-waiting')).toHaveText('正在等待文本接口')
  await expect(page.getByTestId('studio-elapsed')).toHaveText('已用时 0 秒')
  await expect(page.getByTestId('slow-text-note')).toHaveCount(0)

  // 推进 61 秒：本地已耗时每秒刷新，文本等待出现 60 秒安抚。
  await page.clock.fastForward(61_000)
  await expect(page.getByTestId('studio-elapsed')).toHaveText('已用时 1 分 1 秒')
  await expect(page.getByTestId('slow-text-note')).toHaveText(
    '响应较慢，仍在等待；可以继续等待或取消',
  )

  // 文本响应到达后照常走完管线并入库。
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  expect(await listStories(page)).toHaveLength(1)
})
