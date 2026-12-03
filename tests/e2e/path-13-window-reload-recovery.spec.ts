import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { SCENE_MARKERS } from './story-fixture'
import {
  closeHarness,
  configureSettings,
  countFiles,
  expect,
  launchHarness,
  listStories,
  removeHarnessDir,
  test,
} from './fixtures'

/**
 * 路径 13（v1.1 13 号票、spec §5 恢复入口）：窗口重载恢复。
 *
 * 进行中的会话在主进程继续：重载后进入创作台出现「上次的创作还在进行」横幅，
 * 可继续等待（进入生成屏并显示阶段，不补发历史槽位/耗时）或取消（清理临时
 * 文件并释放会话）。失败会话出现「上次生成未完成」横幅，可重试（复用原会话，
 * 成功进预览、再次失败显示新原因）或取消。
 *
 * 恢复入口只活在当前应用进程内：关闭并重启应用后不得再出现横幅（ADR-0001）。
 */
test('路径 13a：重载后进行中横幅、继续等待与取消清理临时文件', async ({ harness }) => {
  const { page, stub, userDataDir } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate', imageHold: [SCENE_MARKERS.second] })
  const generationsDir = path.join(userDataDir, 'tmp', 'generations')

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-phase')).toHaveText('正在画插图…', { timeout: 60_000 })
  await expect(page.getByTestId('illustration-slot').first()).toHaveAttribute(
    'data-status',
    'ready',
    { timeout: 30_000 },
  )
  await expect.poll(() => countFiles(generationsDir), { timeout: 15_000 }).toBeGreaterThan(0)

  await page.reload()
  await expect(page.getByTestId('library-view')).toBeVisible()
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('recovery-banner')).toHaveAttribute('data-kind', 'running', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('recovery-title')).toHaveText('上次的创作还在进行')
  await expect(page.getByTestId('recovery-detail')).toHaveText('当前阶段：正在画插图…')
  // 有未完成会话时两个创建入口都禁用。
  await expect(page.getByTestId('inspiration-create')).toBeDisabled()
  await expect(page.getByTestId('surprise-create')).toBeDisabled()

  // 继续等待：进入生成屏并显示阶段；历史槽位与耗时都不补发。
  await page.getByTestId('recovery-primary').click()
  await expect(page.getByTestId('studio-generating')).toBeVisible()
  await expect(page.getByTestId('studio-phase')).toHaveText('正在画插图…')
  await expect(page.getByTestId('studio-summary')).toHaveText('上次的创作仍在进行')
  await expect(page.getByTestId('studio-slots-preparing')).toBeVisible()
  await expect(page.getByTestId('studio-elapsed')).toContainText('已用时')

  await page.getByTestId('studio-cancel').click()
  await expect(page.getByTestId('leave-confirm')).toBeVisible()
  await page.getByTestId('confirm-leave').click()
  await expect(page.getByTestId('studio-input')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('recovery-banner')).toHaveCount(0)
  await expect(page.getByTestId('surprise-create')).toBeEnabled()
  await expect.poll(() => countFiles(generationsDir), { timeout: 15_000 }).toBe(0)
  expect(await listStories(page)).toHaveLength(0)
})

test('路径 13b：重载后失败横幅重试复用原会话并进入成品预览', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({
    storyTextPlan: ['invalid-json', 'invalid-json', 'ok'],
    imagePollPlan: 'all-immediate',
  })

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-failed')).toBeVisible({ timeout: 60_000 })
  expect(stub.textRequests).toHaveLength(2)

  await page.reload()
  await expect(page.getByTestId('library-view')).toBeVisible()
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('recovery-banner')).toHaveAttribute('data-kind', 'failed', {
    timeout: 15_000,
  })
  await expect(page.getByTestId('recovery-title')).toHaveText('上次生成未完成')
  await expect(page.getByTestId('recovery-detail')).toHaveText('失败阶段：校验')
  await expect(page.getByTestId('surprise-create')).toBeDisabled()

  await page.getByTestId('recovery-primary').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => stub.textRequests.length).toBe(3)
  expect(stub.imageSubmits).toHaveLength(2)
  expect(await listStories(page)).toHaveLength(1)

  // 完成后回到创作台，创建入口恢复可用。
  await page.getByTestId('back-to-input').click()
  await expect(page.getByTestId('surprise-create')).toBeEnabled()
})

test('路径 13c：失败横幅重试再次失败显示新的失败原因', async ({ harness }) => {
  const { page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ storyTextPlan: ['invalid-json', 'invalid-json', 'http-500'] })

  await page.getByTestId('library-fab').click()
  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-failed')).toBeVisible({ timeout: 60_000 })

  await page.reload()
  await expect(page.getByTestId('library-view')).toBeVisible()
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('recovery-banner')).toHaveAttribute('data-kind', 'failed', {
    timeout: 15_000,
  })

  await page.getByTestId('recovery-primary').click()
  await expect(page.getByTestId('studio-failed')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByTestId('failure-stage')).toHaveText('文本')
  await expect(page.getByTestId('failure-reason')).toHaveText('其他问题')
  expect(stub.textRequests).toHaveLength(3)
  expect(await listStories(page)).toHaveLength(0)
})

test('路径 13d：恢复入口不跨应用重启持久化', async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'storiette-e2e-recovery-'))
  const userDataDir = path.join(base, 'userData')

  const first = await launchHarness({ tmpDir: base, userDataDir })
  try {
    await configureSettings(first.page, first.stub)
    first.stub.configure({ imagePollPlan: 'all-immediate', imageHold: [SCENE_MARKERS.second] })
    await first.page.getByTestId('library-fab').click()
    await first.page.getByTestId('surprise-create').click()
    await expect(first.page.getByTestId('studio-phase')).toHaveText('正在画插图…', {
      timeout: 60_000,
    })
  } finally {
    // 退出会取消未完成会话并清理临时文件；重启后不应再有恢复入口。
    await closeHarness(first)
  }

  const second = await launchHarness({ tmpDir: base, userDataDir })
  try {
    await expect(second.page.getByTestId('library-view')).toBeVisible()
    await second.page.getByTestId('library-fab').click()
    await expect(second.page.getByTestId('studio-input')).toBeVisible()
    await expect(second.page.getByTestId('recovery-banner')).toHaveCount(0)
    await expect(second.page.getByTestId('surprise-create')).toBeEnabled()
    expect(await listStories(second.page)).toHaveLength(0)
  } finally {
    await closeHarness(second)
    await removeHarnessDir(second)
  }
})
