import { THEME_TAGS } from '../../src/core/rules/tags'
import {
  ANIMAL_CHARACTER_POOL,
  CHARACTER_POOL,
  HUMAN_CHARACTER_POOL,
  OBJECT_POOL,
  SCENE_POOL,
} from '../../src/core/seed/pools'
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
  // 默认主角「不限」不输出主角类型行，避免噪音（spec §2）。
  expect(firstMessage).not.toContain('主角类型')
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
  expect(secondMessage).not.toContain('主角类型')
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

/**
 * v1.1 票 16：给随机惊喜选方向 → stub 用户消息含「倾向主题」行、种子主标签
 * 属于所选；「换一篇」沿用同一方向并移除「主标签不得与最近一篇相同」。
 * 不发起真实 AI。
 */
test('路径 2c：主题方向进入用户消息并约束种子主标签', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-input')).toBeVisible()
  await expect(page.getByTestId('preferred-tag-count')).toHaveText('已选 0/3')

  // 展开五簇 chip：25 个标签，最多选 3，点同一 chip 取消。
  await page.getByTestId('preferred-tags-summary').click()
  await expect(page.getByTestId('preferred-tag')).toHaveCount(25)
  await page.getByTestId('preferred-tag').filter({ hasText: '勇气' }).click()
  await page.getByTestId('preferred-tag').filter({ hasText: '好奇心' }).click()
  await expect(page.getByTestId('preferred-tag-count')).toHaveText('已选 2/3')
  await expect(page.getByTestId('preferred-tag').filter({ hasText: '勇气' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByTestId('preferred-tag').filter({ hasText: '勇气' }).click()
  await expect(page.getByTestId('preferred-tag-count')).toHaveText('已选 1/3')
  await page.getByTestId('preferred-tag').filter({ hasText: '勇气' }).click()
  await expect(page.getByTestId('preferred-tag-count')).toHaveText('已选 2/3')

  await page.getByTestId('surprise-create').click()
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })

  const firstMessage = stub.textRequests[0]?.userMessage ?? ''
  const seed = parseSeedFromUserMessage(firstMessage)
  expect(seed).not.toBeNull()
  const mainTag = seed?.mainTag ?? ''
  expect(['勇气', '好奇心']).toContain(mainTag)
  expect(firstMessage).toContain(
    `倾向主题（尽量涉及，不强制）：${mainTag === '勇气' ? '好奇心' : '勇气'}`,
  )

  // 换一篇沿用同一方向；带方向的避免清单不再要求主标签与最近一篇不同。
  await page.getByTestId('regenerate').click()
  await expect.poll(() => stub.textRequests.length, { timeout: 60_000 }).toBe(2)
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })

  const secondMessage = stub.textRequests[1]?.userMessage ?? ''
  expect(secondMessage).toContain('模式：换一篇（随机惊喜）')
  const secondSeed = parseSeedFromUserMessage(secondMessage)
  expect(['勇气', '好奇心']).toContain(secondSeed?.mainTag ?? '')
  expect(secondMessage).toContain(
    `倾向主题（尽量涉及，不强制）：${secondSeed?.mainTag === '勇气' ? '好奇心' : '勇气'}`,
  )
  expect(secondMessage).toContain('避免清单（最近 5 篇')
  expect(secondMessage).not.toContain('主标签不得与最近一篇相同')
  expect(secondMessage).toContain('ending_form 不得与最近一篇相同')

  // 方向在本次创作台会话内保留：再写一篇回到输入时仍显示已选 2/3。
  await page.getByTestId('back-to-input').click()
  await expect(page.getByTestId('studio-input')).toBeVisible()
  await expect(page.getByTestId('preferred-tag-count')).toHaveText('已选 2/3')

  // 「清除方向」一次回到纯随机。
  await page.getByTestId('preferred-tags-summary').click()
  await page.getByTestId('preferred-tags-clear').click()
  await expect(page.getByTestId('preferred-tag-count')).toHaveText('已选 0/3')
  await expect(page.getByTestId('preferred-tags-clear')).toHaveCount(0)
})

/**
 * v1.1 票 17：主角类型三选（默认不限）只过滤角色子池；选「人类」时
 * stub 收到的种子角色来自人类子池，摘要显示「方向」与「主角」，
 * 「换一篇」沿用类型，选择在创作台会话内保留，灵感创作不受影响。
 * 不发起真实 AI。
 */
test('路径 2d：主角类型过滤角色采样并在会话内保留', async ({ harness }) => {
  const { page, stub } = harness

  await configureSettings(page, stub)
  stub.configure({ textDelayMs: 600 })
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-input')).toBeVisible()

  // 默认不限；文案不再写「由模型自选题材」。
  await expect(page.getByTestId('protagonist-type')).toHaveCount(3)
  await expect(page.getByTestId('protagonist-type').filter({ hasText: '不限' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByTestId('studio-input')).not.toContainText('由模型自选题材')

  // 选方向「勇气」与主角「人类」。
  await page.getByTestId('preferred-tags-summary').click()
  await page.getByTestId('preferred-tag').filter({ hasText: '勇气' }).click()
  await page.getByTestId('protagonist-type').filter({ hasText: '人类' }).click()
  await expect(page.getByTestId('protagonist-type').filter({ hasText: '人类' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByTestId('surprise-create').click()

  // 生成中摘要：年龄带＋模式＋方向＋主角。
  await expect(page.getByTestId('studio-summary')).toContainText('方向：勇气')
  await expect(page.getByTestId('studio-summary')).toContainText('主角：人类')
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })

  const firstMessage = stub.textRequests[0]?.userMessage ?? ''
  const firstSeed = parseSeedFromUserMessage(firstMessage)
  expect(firstSeed?.mainTag).toBe('勇气')
  expect(HUMAN_CHARACTER_POOL).toContain(firstSeed?.character ?? '')
  expect(ANIMAL_CHARACTER_POOL).not.toContain(firstSeed?.character ?? '')
  // spec §2：选了人类主角，用户消息在模式行后带主角类型行。
  expect(firstMessage).toContain(`模式：随机惊喜\n主角类型：人类\n创作种子（必须使用）：`)

  // 换一篇沿用同一主角类型。
  await page.getByTestId('regenerate').click()
  await expect.poll(() => stub.textRequests.length, { timeout: 60_000 }).toBe(2)
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  const secondMessage = stub.textRequests[1]?.userMessage ?? ''
  const secondSeed = parseSeedFromUserMessage(secondMessage)
  expect(secondSeed?.mainTag).toBe('勇气')
  expect(HUMAN_CHARACTER_POOL).toContain(secondSeed?.character ?? '')
  expect(secondMessage).toContain(
    `模式：换一篇（随机惊喜）\n主角类型：人类\n创作种子（必须使用）：`,
  )

  // 回到输入：选择仍在（本次会话内保留）。
  await page.getByTestId('back-to-input').click()
  await expect(page.getByTestId('protagonist-type').filter({ hasText: '人类' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // 灵感创作不受主角类型影响：走灵感模板、不带种子。
  await page.getByTestId('inspiration-input').fill('一条红围巾')
  await page.getByTestId('inspiration-create').click()
  await expect.poll(() => stub.textRequests.length, { timeout: 60_000 }).toBe(3)
  await expect(page.getByTestId('studio-preview')).toBeVisible({ timeout: 60_000 })
  const inspirationMessage = stub.textRequests[2]?.userMessage ?? ''
  expect(inspirationMessage).toContain('灵感（原文）：一条红围巾')
  expect(inspirationMessage).not.toContain('- 角色：')
  expect(inspirationMessage).not.toContain('主角类型')
})
