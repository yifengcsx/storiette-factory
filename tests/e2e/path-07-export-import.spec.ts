import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  FAKE_IMAGE_API_KEY,
  FAKE_TEXT_API_KEY,
  configureSettings,
  expect,
  getSettingsView,
  launchHarness,
  listStories,
  closeHarness,
  removeHarnessDir,
  seedStoryViaIpc,
  test,
  type Harness,
} from './fixtures'
import { installDialogStubs, readDialogLog } from './dialog-stubs'
import {
  backToLibrary,
  expectImportDone,
  expectImportError,
  exportLibrary,
  exportPathIn,
  importLibrary,
  importLibraryViaIpc,
  openSettings,
  readImportWarnings,
} from './archive'
import {
  entriesContain,
  readManifestJson,
  readZipEntries,
  repackZip,
  rewriteManifest,
  textEntries,
} from './zip'
import { EXPECTED_WORD_COUNT, REGENERATED_TITLE } from './story-fixture'

/**
 * 路径 7（spec E2E 冒烟 7、覆盖矩阵 E）：导出/导入全链路。
 *
 * 导出用设置页真实按钮 + 保存框桩；检查 ZIP 条目与 manifest。导入在独立
 * profile（独立临时 userData 的第二个 app 实例）里进行，避免同库互相干扰；
 * 坏包/高版本/损坏篇通过程序化重打包生成，不提交坏 ZIP 二进制。
 */

interface ManifestStoryLike {
  id: string
  title: string
  word_count: number
  main_tag: string
  ending_form: string
  illustrations: Array<{ file: string; scene_index: number }>
}

interface ManifestLike {
  format_version: number
  app: string
  stories: ManifestStoryLike[]
}

/** 用 stub 生成两篇故事并导出到 `targetPath`；返回导出的 manifest。 */
async function exportTwoStories(
  harness: Harness,
  targetPath: string,
): Promise<{ manifest: ManifestLike; stories: Awaited<ReturnType<typeof seedStoryViaIpc>>[] }> {
  const { app, page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })

  const first = await seedStoryViaIpc(page)
  const second = await seedStoryViaIpc(page)
  expect(second.title).toBe(REGENERATED_TITLE)

  await openSettings(page)
  await exportLibrary(app, page, targetPath)
  const manifest = (await readManifestJson(targetPath)) as unknown as ManifestLike
  return { manifest, stories: [first, second] }
}

/** 每个用例一个全新 profile；失败时保留目录便于诊断。 */
async function withFreshProfile(fn: (target: Harness) => Promise<void>): Promise<void> {
  const target = await launchHarness()
  try {
    await fn(target)
  } catch (error) {
    console.log(`[e2e] 导入目标 profile 失败现场保留：${target.tmpDir}`)
    await closeHarness(target)
    throw error
  }
  await closeHarness(target)
  await removeHarnessDir(target)
}

test('路径 7a：导出 ZIP 含 manifest 与全部插图、不含设置/密钥', async ({ harness }) => {
  const { app, page } = harness
  const exportPath = exportPathIn(harness.tmpDir, 'export-a.zip')
  const { manifest, stories } = await exportTwoStories(harness, exportPath)

  // 保存框参数：标题与默认文件名（本机时区 YYYYMMDD）。
  const log = await readDialogLog(app)
  expect(log.save).toHaveLength(1)
  expect(log.save[0]?.title).toBe('导出故事库')
  const today = new Date()
  const stamp = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(
    today.getDate(),
  ).padStart(2, '0')}`
  expect(log.save[0]?.defaultPath).toBe(`storiette-library-${stamp}.zip`)

  expect(manifest.format_version).toBe(1)
  expect(manifest.app).toBe('storiette-factory')
  expect(manifest.stories.map((story) => story.id).sort()).toEqual(
    stories.map((story) => story.id).sort(),
  )

  // 条目：manifest + 每篇两张插图（导出文件名按 scene_index 重新编号）。
  const entries = await readZipEntries(exportPath)
  const names = entries.map((entry) => entry.name).sort()
  const expectedImages = stories.flatMap((story) => [
    `images/${story.id}/0.png`,
    `images/${story.id}/1.png`,
  ])
  expect(names).toEqual(['manifest.json', ...expectedImages].sort())
  for (const story of manifest.stories) {
    expect(story.illustrations.map((illustration) => illustration.file)).toEqual([
      `images/${story.id}/0.png`,
      `images/${story.id}/1.png`,
    ])
  }

  // 不含设置/密钥：无 settings 条目，所有文本条目零命中假 key/凭据/密文。
  expect(names.some((name) => name.toLowerCase().includes('settings'))).toBe(false)
  const texts = textEntries(entries)
  expect(texts.some((entry) => entry.name === 'manifest.json')).toBe(true)
  for (const needle of [
    FAKE_TEXT_API_KEY,
    FAKE_IMAGE_API_KEY,
    'Authorization',
    'enc:v1:',
    harness.userDataDir,
  ]) {
    expect(entriesContain(entries, needle)).toEqual([])
  }

  // 取消保存框：不写文件、界面不显示错误（cancelled 不是错误）。
  await installDialogStubs(app, { save: { canceled: true } })
  await page.getByTestId('settings-export').click()
  await expect(page.getByTestId('settings-archive-status')).toHaveCount(0)
  const cancelLog = await readDialogLog(app)
  expect(cancelLog.save).toHaveLength(1)
  expect(cancelLog.save[0]?.title).toBe('导出故事库')
  const zipFiles = (await readdir(harness.tmpDir)).filter((name) => name.endsWith('.zip'))
  expect(zipFiles).toEqual(['export-a.zip'])
})

test('路径 7b：新 profile 导入计数、书架刷新、重复导入全 skipped 且不覆盖', async ({ harness }) => {
  const exportPath = exportPathIn(harness.tmpDir, 'export-b.zip')
  const { manifest } = await exportTwoStories(harness, exportPath)
  const sourceIds = manifest.stories.map((story) => story.id)

  await withFreshProfile(async (target) => {
    await openSettings(target.page)
    await importLibrary(target.app, target.page, exportPath)
    await expectImportDone(target.page, '导入 2 篇 · 跳过 0 篇 · 失败 0 篇')

    // 导入后书架自动刷新（设置页的 onLibraryChanged）。
    await backToLibrary(target.page)
    await expect(target.page.getByTestId('story-card')).toHaveCount(2)
    const imported = await listStories(target.page)
    expect(imported.map((story) => story.id).sort()).toEqual([...sourceIds].sort())
    expect(imported.map((story) => story.title).sort()).toEqual(
      manifest.stories.map((story) => story.title).sort(),
    )

    // 记录插图文件时间：重复导入必须全部跳过，不覆盖已有文件。
    const storyId = sourceIds[0] ?? ''
    const illustrationPath = path.join(target.userDataDir, 'illustrations', storyId, '0.png')
    const before = await stat(illustrationPath)

    await openSettings(target.page)
    await importLibrary(target.app, target.page, exportPath)
    await expectImportDone(target.page, '导入 0 篇 · 跳过 2 篇 · 失败 0 篇')

    const after = await stat(illustrationPath)
    expect(after.mtimeMs).toBe(before.mtimeMs)
    const afterList = await listStories(target.page)
    expect(afterList.map((story) => story.id).sort()).toEqual([...sourceIds].sort())
  })
})

test('路径 7c：坏 manifest 与高版本整包拒绝、书架不变', async ({ harness }) => {
  const exportPath = exportPathIn(harness.tmpDir, 'export-c.zip')
  const { manifest } = await exportTwoStories(harness, exportPath)
  const missingManifestPath = exportPathIn(harness.tmpDir, 'missing-manifest.zip')
  await repackZip(exportPath, missingManifestPath, (entries) =>
    entries.filter((entry) => entry.name !== 'manifest.json'),
  )
  const invalidJsonPath = exportPathIn(harness.tmpDir, 'invalid-json.zip')
  await repackZip(exportPath, invalidJsonPath, (entries) =>
    entries.map((entry) =>
      entry.name === 'manifest.json'
        ? { name: entry.name, bytes: Buffer.from('{ not valid json', 'utf8') }
        : entry,
    ),
  )
  const futureVersionPath = exportPathIn(harness.tmpDir, 'future-version.zip')
  await rewriteManifest(exportPath, futureVersionPath, (current) => ({
    ...current,
    format_version: 2,
  }))

  await withFreshProfile(async (target) => {
    // 先造一篇本地故事，证明坏包导入不会改变书架。
    await configureSettings(target.page, target.stub)
    target.stub.configure({ imagePollPlan: 'all-immediate' })
    await seedStoryViaIpc(target.page)
    const before = (await listStories(target.page)).map((story) => story.id)

    await openSettings(target.page)
    // 界面按设计只展示脱敏中文消息；错误码经公开 IPC 断言。
    for (const [file, uiMessage, expectedCode] of [
      [missingManifestPath, '导入包缺少 manifest.json', 'E_IMPORT_FORMAT'],
      [invalidJsonPath, 'manifest.json 不是合法 JSON', 'E_IMPORT_FORMAT'],
    ] as const) {
      await importLibrary(target.app, target.page, file)
      await expectImportError(target.page, uiMessage)
      const direct = await importLibraryViaIpc(target.page)
      expect(direct).toMatchObject({ ok: false, code: expectedCode })
      expect((await listStories(target.page)).map((story) => story.id)).toEqual(before)
    }

    await importLibrary(target.app, target.page, futureVersionPath)
    await expectImportError(target.page, '导入包版本高于当前应用支持的版本')
    const versionResult = await importLibraryViaIpc(target.page)
    expect(versionResult).toMatchObject({ ok: false, code: 'E_IMPORT_VERSION' })
    expect((await listStories(target.page)).map((story) => story.id)).toEqual(before)
    expect(manifest.stories).toHaveLength(2)
  })
})

test('路径 7d：损坏篇只失败该篇、其他篇导入并给出 warnings', async ({ harness }) => {
  const exportPath = exportPathIn(harness.tmpDir, 'export-d.zip')
  const { manifest } = await exportTwoStories(harness, exportPath)
  const badStoryId = manifest.stories[0]?.id ?? ''
  const goodStoryId = manifest.stories[1]?.id ?? ''
  const damagedPath = exportPathIn(harness.tmpDir, 'damaged-field.zip')
  await rewriteManifest(exportPath, damagedPath, (current) => {
    const stories = (current['stories'] as Array<Record<string, unknown>>).map((story) => {
      if (story['id'] !== badStoryId) {
        return story
      }
      const clone = { ...story }
      delete clone['title']
      return clone
    })
    return { ...current, stories }
  })

  await withFreshProfile(async (target) => {
    await openSettings(target.page)
    await importLibrary(target.app, target.page, damagedPath)
    await expectImportDone(target.page, '导入 1 篇 · 跳过 0 篇 · 失败 1 篇')

    const warnings = await readImportWarnings(target.page)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(badStoryId)
    expect(warnings[0]).toContain('title')

    await backToLibrary(target.page)
    await expect(target.page.getByTestId('story-card')).toHaveCount(1)
    const stories = await listStories(target.page)
    expect(stories.map((story) => story.id)).toEqual([goodStoryId])
  })
})

test('路径 7e：缺少图片条目的篇失败、其他篇继续导入', async ({ harness }) => {
  const exportPath = exportPathIn(harness.tmpDir, 'export-e.zip')
  const { manifest } = await exportTwoStories(harness, exportPath)
  const badStoryId = manifest.stories[0]?.id ?? ''
  const goodStoryId = manifest.stories[1]?.id ?? ''
  const missingImagePath = exportPathIn(harness.tmpDir, 'missing-image.zip')
  // 只删坏篇的两张图之一：manifest 仍声明它，导入时该篇缺文件失败。
  await repackZip(exportPath, missingImagePath, (entries) =>
    entries.filter((entry) => entry.name !== `images/${badStoryId}/1.png`),
  )

  await withFreshProfile(async (target) => {
    await openSettings(target.page)
    await importLibrary(target.app, target.page, missingImagePath)
    await expectImportDone(target.page, '导入 1 篇 · 跳过 0 篇 · 失败 1 篇')

    const warnings = await readImportWarnings(target.page)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(badStoryId)
    expect(warnings[0]).toContain('1.png')

    await backToLibrary(target.page)
    await expect(target.page.getByTestId('story-card')).toHaveCount(1)
    const stories = await listStories(target.page)
    expect(stories.map((story) => story.id)).toEqual([goodStoryId])
  })
})

test('路径 7f：导入重算字数、非当前枚举标签/结局可导入、设置与密钥不受影响', async ({
  harness,
}) => {
  const exportPath = exportPathIn(harness.tmpDir, 'export-f.zip')
  const { manifest } = await exportTwoStories(harness, exportPath)
  const targetStoryId = manifest.stories[0]?.id ?? ''
  const customizedPath = exportPathIn(harness.tmpDir, 'customized.zip')
  await rewriteManifest(exportPath, customizedPath, (current) => {
    const stories = (current['stories'] as Array<Record<string, unknown>>).map((story) => {
      if (story['id'] !== targetStoryId) {
        return story
      }
      return {
        ...story,
        word_count: 999,
        main_tag: '星际旅行',
        ending_form: '开放式结局',
      }
    })
    return { ...current, stories }
  })

  await withFreshProfile(async (target) => {
    await configureSettings(target.page, target.stub)
    await openSettings(target.page)
    // 导入前写入目标 profile 自己的设置，导入不得触碰。
    await target.page.getByTestId('settings-text-model').fill('target-model')
    await target.page.getByTestId('settings-save').click()
    await expect(target.page.getByTestId('settings-save-status')).toHaveText('已保存')
    const before = await getSettingsView(target.page)
    expect(before.text.model).toBe('target-model')
    expect(before.text.key.configured).toBe(true)

    await importLibrary(target.app, target.page, customizedPath)
    await expectImportDone(target.page, '导入 2 篇 · 跳过 0 篇 · 失败 0 篇')

    const after = await getSettingsView(target.page)
    expect(after).toEqual(before)

    const stories = await listStories(target.page)
    const customized = stories.find((story) => story.id === targetStoryId)
    expect(customized?.wordCount).toBe(EXPECTED_WORD_COUNT)
    expect(customized?.mainTag).toBe('星际旅行')

    await backToLibrary(target.page)
    const card = target.page.getByTestId('story-card').filter({ hasText: customized?.title ?? '' })
    await expect(card).toContainText('星际旅行')
    await expect(card).toContainText(`${EXPECTED_WORD_COUNT} 字`)
  })
})
