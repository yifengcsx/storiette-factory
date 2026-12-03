import {
  E2E_TEXT_MODEL,
  FAKE_IMAGE_API_KEY,
  FAKE_TEXT_API_KEY,
  expect,
  getSettingsView,
  listStories,
  test,
  tryUpdateSettings,
} from './fixtures'

/**
 * 路径 9（spec E2E 冒烟 9）：设置页写草稿 Base URL/Key/模型 → 文本测试
 * 连接成功显示延迟；图片测试先过应用内花费确认层——取消后 stub 零提交，
 * 确认后恰 1 张 768×768 且无图片下载请求。
 *
 * 断言只看界面文案与 stub 请求日志；文本测试不写库、不建会话（故事列表仍空）。
 */
test('路径 9：文本测试连接成功与图片测试的花费确认', async ({ harness }) => {
  const { page, stub } = harness
  stub.configure({ imagePollPlan: 'all-immediate' })

  await page.getByTestId('library-settings').click()
  await expect(page.getByTestId('settings-view')).toBeVisible()
  await expect(page.getByTestId('settings-text-section')).toBeVisible()
  await expect(page.getByTestId('settings-text-section')).toContainText(
    '只验证连接，不预测长故事耗时',
  )
  await expect(page.getByTestId('settings-image-section')).toBeVisible()

  // 草稿：Base URL 指向 stub、模型名、假密钥。
  await page.getByTestId('settings-text-base-url').fill(stub.textBaseUrl)
  await page.getByTestId('settings-text-model').fill(E2E_TEXT_MODEL)
  await page.getByTestId('settings-text-api-key').fill(FAKE_TEXT_API_KEY)

  // 文本测试：用草稿值，不保存。
  await page.getByTestId('settings-text-test').click()
  const textResult = page.getByTestId('settings-text-test-result')
  await expect(textResult).toHaveAttribute('data-state', 'success')
  await expect(textResult).toContainText('连接成功（延迟')
  await expect(textResult).toContainText('ms）')
  await expect(page.getByTestId('settings-save-status')).toHaveCount(0)

  expect(stub.textRequests).toHaveLength(1)
  expect(stub.textRequests[0]?.userMessage).toBe('请只回复：ok')
  expect(stub.textRequests[0]?.model).toBe(E2E_TEXT_MODEL)
  expect(stub.textRequests[0]?.authorization).toBe(`Bearer ${FAKE_TEXT_API_KEY}`)
  expect(stub.imageSubmits).toHaveLength(0)
  expect(await listStories(page)).toHaveLength(0)

  // 保存草稿：尾号提示不含明文。
  await page.getByTestId('settings-save').click()
  await expect(page.getByTestId('settings-save-status')).toHaveText('已保存')
  await expect(page.getByTestId('settings-text-key-status')).toContainText('已配置（…0001）')

  // 图片测试：先出现花费确认层；取消不发起提交。
  await page.getByTestId('settings-image-api-key').fill(FAKE_IMAGE_API_KEY)
  await page.getByTestId('settings-image-test').click()
  await expect(page.getByTestId('settings-image-cost-confirm')).toBeVisible()
  await page.getByTestId('settings-image-cost-cancel').click()
  await expect(page.getByTestId('settings-image-cost-confirm')).toHaveCount(0)
  expect(stub.imageSubmits).toHaveLength(0)
  await expect(page.getByTestId('settings-image-test-result')).toHaveAttribute('data-state', 'idle')

  // 确认后：恰 1 张 768×768，无图片下载请求。
  await page.getByTestId('settings-image-test').click()
  await expect(page.getByTestId('settings-image-cost-confirm')).toBeVisible()
  await page.getByTestId('settings-image-cost-ok').click()
  const imageResult = page.getByTestId('settings-image-test-result')
  await expect(imageResult).toHaveAttribute('data-state', 'success', { timeout: 30_000 })
  await expect(imageResult).toContainText('连接成功（延迟')

  expect(stub.imageSubmits).toHaveLength(1)
  const submit = stub.imageSubmits[0]
  expect(submit?.authorization).toBe(`Bearer ${FAKE_IMAGE_API_KEY}`)
  expect(submit?.model).toBe('wan2.7-image')
  expect(submit?.size).toBe('768*768')
  expect(submit?.n).toBe(1)
  expect(submit?.watermark).toBe(false)
  expect(submit?.thinkingMode).toBe(false)
  expect(submit?.prompt).toContain('儿童绘本水彩插画')
  expect(stub.taskPolls).toEqual([{ taskId: submit?.taskId ?? '', status: 'SUCCEEDED' }])
  expect(stub.imageDownloads).toHaveLength(0)

  // v1.1：设置视图不再有 studio 段；studio.lastAgeBand 作为未知键被拒绝。
  const view = await getSettingsView(page)
  expect(view).not.toHaveProperty('studio')
  expect(await tryUpdateSettings(page, { studio: { lastAgeBand: '8-9' } })).toEqual({
    ok: false,
    code: 'E_INVALID_INPUT',
  })
})
