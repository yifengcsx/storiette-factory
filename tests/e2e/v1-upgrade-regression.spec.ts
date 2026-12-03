import { existsSync, statSync } from 'node:fs'
import { mkdir, mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import {
  closeHarness,
  configureSettings,
  expect,
  launchHarness,
  listStories,
  removeHarnessDir,
  seedStoryViaIpc,
  test,
  type Harness,
} from './fixtures'
import { installDialogStubs } from './dialog-stubs'
import {
  backToLibrary,
  expectImportDone,
  exportLibrary,
  exportPathIn,
  importLibrary,
  openSettings,
} from './archive'
import { analyzePdf, compactAllText } from './pdf'
import { readManifestJson, readZipEntries, writeZipEntries } from './zip'
import { readImageFixture } from './image-fixture'
import {
  V1_EIGHT_TEN_ID,
  V1_EIGHT_TEN_TITLE,
  V1_EIGHT_TEN_WORD_COUNT,
  V1_SIX_SEVEN_ID,
  V1_SIX_SEVEN_TITLE,
  createV1Library,
  type V1LibraryFixture,
} from '../fixtures/v1-library'

/**
 * 19 号票：v1.0 数据升级回归（真实 Electron + stub AI）。
 *
 * 每次启动前用冻结的 v1.0.0 schema 预置 `<userData>/library.db` 与插图文件，
 * 让应用完成真实迁移，再断言旧 8–10 故事在书架/阅读器/打印稿/导出中的只读值、
 * 删除与旧包恢复语义，以及升级后主流程仍可用。全程不发起真实 AI。
 */

interface LiveStoryRow {
  id: string
  ageBand: string
  promptVersion: string
  wordCount: number
  preferredTags: string[] | null
}

interface LiveLibrarySnapshot {
  userVersion: number
  tables: string[]
  stories: Map<string, LiveStoryRow>
}

/** 直接读真实库（只读连接）验证迁移结果与「无墓碑」。 */
function readLiveLibrary(userDataDir: string): LiveLibrarySnapshot {
  const db = new Database(path.join(userDataDir, 'library.db'), {
    readonly: true,
    fileMustExist: true,
  })
  try {
    const userVersion = db.pragma('user_version', { simple: true }) as number
    const tables = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as Array<{ name: string }>
    ).map((row) => row.name)
    const rows = db
      .prepare('SELECT id, age_band, prompt_version, word_count, preferred_tags_json FROM stories')
      .all() as Array<{
      id: string
      age_band: string
      prompt_version: string
      word_count: number
      preferred_tags_json: string | null
    }>
    const stories = new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          ageBand: row.age_band,
          promptVersion: row.prompt_version,
          wordCount: row.word_count,
          preferredTags:
            row.preferred_tags_json === null
              ? null
              : (JSON.parse(row.preferred_tags_json) as string[]),
        },
      ]),
    )
    return { userVersion, tables, stories }
  } finally {
    db.close()
  }
}

/**
 * 预置 v1.0 库后启动应用；失败保留临时目录，成功后整目录删除。
 * 复用 fixtures 的 `tmpDir`/`userDataDir` 启动选项，不新增 main 侧钩子。
 */
async function withV1Harness(
  run: (harness: Harness, fixture: V1LibraryFixture) => Promise<void>,
): Promise<void> {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-v1-upgrade-e2e-'))
  const userDataDir = path.join(tmpDir, 'userData')
  await mkdir(userDataDir, { recursive: true })
  const fixture = createV1Library({ userDataDir })
  const harness = await launchHarness({ tmpDir, userDataDir })
  try {
    await run(harness, fixture)
  } catch (error) {
    console.log(`[e2e] v1 升级失败现场保留：${tmpDir}`)
    await closeHarness(harness)
    throw error
  }
  await closeHarness(harness)
  await removeHarnessDir(harness)
}

interface ManifestLike {
  format_version: number
  stories: Array<Record<string, unknown>>
}

function manifestStory(manifest: ManifestLike, id: string): Record<string, unknown> {
  const story = manifest.stories.find((entry) => entry['id'] === id)
  if (story === undefined) {
    throw new Error(`导出清单缺少故事 ${id}`)
  }
  return story
}

test('v1 升级回归 A：旧 8–10 故事可显示、阅读、打印、导出，迁移备份与旧值只读', async () => {
  await withV1Harness(async (harness, fixture) => {
    const { app, page, stub, tmpDir, userDataDir } = harness

    // 书架：两篇旧故事都在。
    await expect(page.getByTestId('story-card')).toHaveCount(2)
    await expect(page.getByTestId('library-view')).toContainText(V1_SIX_SEVEN_TITLE)
    await expect(page.getByTestId('library-view')).toContainText(V1_EIGHT_TEN_TITLE)

    // 真实启动完成 v1→v2 迁移：先备份 .bak-v1，旧行方向读为 NULL。
    expect(existsSync(`${fixture.dbPath}.bak-v1`)).toBe(true)
    const migrated = readLiveLibrary(userDataDir)
    expect(migrated.userVersion).toBe(2)
    expect(migrated.tables).toEqual(['settings', 'stories', 'story_illustrations'])
    expect(migrated.stories.get(V1_EIGHT_TEN_ID)).toEqual({
      id: V1_EIGHT_TEN_ID,
      ageBand: '8-10',
      promptVersion: '1',
      wordCount: V1_EIGHT_TEN_WORD_COUNT,
      preferredTags: null,
    })

    // 阅读器：8–10 岁只读标签、旧字数与两张插图文件都可读。
    await page.getByTestId('story-card').filter({ hasText: V1_EIGHT_TEN_TITLE }).click()
    await expect(page.getByTestId('reader-view')).toBeVisible()
    const readerMeta = page.locator('.reader-meta')
    await expect(readerMeta).toContainText('8–10 岁')
    await expect(readerMeta).toContainText(`约 ${V1_EIGHT_TEN_WORD_COUNT} 字`)
    const figures = page.getByTestId('reader-view').locator('figure img')
    await expect(figures).toHaveCount(2)
    for (let index = 0; index < 2; index += 1) {
      const image = figures.nth(index)
      await image.scrollIntoViewIfNeeded()
      await expect
        .poll(async () =>
          image.evaluate((element) => {
            const img = element as HTMLImageElement
            return img.complete && img.naturalWidth > 0
          }),
        )
        .toBe(true)
    }

    // 打印稿：PDF 题头显示 8–10 岁与 v1.0 原字数。
    const pdfPath = path.join(tmpDir, 'v1-old-story.pdf')
    await installDialogStubs(app, { save: { canceled: false, filePath: pdfPath } })
    await page.getByTestId('reader-print').click()
    await expect(page.getByRole('dialog', { name: '打印' })).toBeVisible()
    await page.getByRole('button', { name: '导出 PDF' }).click()
    await expect(page.getByRole('dialog', { name: '打印' })).toBeHidden({ timeout: 60_000 })
    await expect.poll(() => existsSync(pdfPath) && statSync(pdfPath).size > 0).toBe(true)
    const pdf = await analyzePdf(pdfPath)
    expect(compactAllText(pdf)).toContain(V1_EIGHT_TEN_TITLE)
    expect(compactAllText(pdf)).toContain('8–10岁')
    expect(compactAllText(pdf)).toContain(`约${V1_EIGHT_TEN_WORD_COUNT}字`)

    await page.getByTestId('reader-back').click()
    await expect(page.getByTestId('library-view')).toBeVisible()

    // 新生成只能选三个新带：8–10 在 IPC validator 被拒，不发起 AI。
    const rejection = await page.evaluate(async () => {
      const api = (
        window as unknown as {
          storiette: {
            generate(input: { ageBand: string; mode: string }): Promise<{
              ok: boolean
              error?: { code?: string }
            }>
          }
        }
      ).storiette
      const result = await api.generate({ ageBand: '8-10', mode: 'surprise' })
      return result.ok ? null : (result.error?.code ?? 'unknown')
    })
    expect(rejection).toBe('E_INVALID_INPUT')

    // 升级后主流程仍可用：生成本身可用（stub AI）。
    await configureSettings(page, stub)
    stub.configure({ imagePollPlan: 'all-immediate' })
    const fresh = await seedStoryViaIpc(page)

    // 导出：格式版本保持 1；旧篇 8-10/prompt 1/无方向，新篇按新带写 prompt 2。
    const exportPath = exportPathIn(tmpDir, 'v1-upgraded.zip')
    await openSettings(page)
    await exportLibrary(app, page, exportPath)
    const manifest = (await readManifestJson(exportPath)) as unknown as ManifestLike
    expect(manifest.format_version).toBe(1)
    const oldEntry = manifestStory(manifest, V1_EIGHT_TEN_ID)
    expect(oldEntry).toMatchObject({
      age_band: '8-10',
      prompt_version: '1',
      word_count: V1_EIGHT_TEN_WORD_COUNT,
    })
    expect(oldEntry).not.toHaveProperty('preferred_tags')
    expect(manifestStory(manifest, fresh.id)).toMatchObject({
      age_band: '6-7',
      prompt_version: '2',
    })
    expect(manifestStory(manifest, V1_SIX_SEVEN_ID)).toMatchObject({
      age_band: '6-7',
      prompt_version: '1',
    })

    // 升级没有改写旧行（age_band / prompt_version / 方向）。
    const after = readLiveLibrary(userDataDir)
    expect(after.stories.get(V1_EIGHT_TEN_ID)).toMatchObject({
      ageBand: '8-10',
      promptVersion: '1',
      preferredTags: null,
    })
  })
})

test('v1 升级回归 B：删除旧故事后导出不含、导入删除前旧包恢复、无墓碑', async () => {
  await withV1Harness(async (harness) => {
    const { app, page, tmpDir, userDataDir } = harness

    // 删除前备份（旧 8–10 篇无 preferred_tags，就是 v1.0 语义的备份）。
    const backupPath = exportPathIn(tmpDir, 'v1-backup.zip')
    await openSettings(page)
    await exportLibrary(app, page, backupPath)
    const backupManifest = (await readManifestJson(backupPath)) as unknown as ManifestLike
    expect(backupManifest.format_version).toBe(1)
    expect(backupManifest.stories.map((story) => story['id'])).toEqual([
      V1_EIGHT_TEN_ID,
      V1_SIX_SEVEN_ID,
    ])
    expect(manifestStory(backupManifest, V1_EIGHT_TEN_ID)).not.toHaveProperty('preferred_tags')

    await backToLibrary(page)
    await expect(page.getByTestId('story-card')).toHaveCount(2)

    // 单篇硬删：故事行、插图行与插图文件一起删除。
    await page.getByRole('button', { name: `删除《${V1_EIGHT_TEN_TITLE}》` }).click()
    await page.getByTestId('delete-confirm-button').click()
    await expect(page.getByTestId('story-card')).toHaveCount(1)
    expect(existsSync(path.join(userDataDir, 'illustrations', V1_EIGHT_TEN_ID))).toBe(false)

    // 删除后导出：manifest 与 ZIP 都不含该篇。
    const afterPath = exportPathIn(tmpDir, 'v1-after-delete.zip')
    await openSettings(page)
    await exportLibrary(app, page, afterPath)
    const afterManifest = (await readManifestJson(afterPath)) as unknown as ManifestLike
    expect(afterManifest.stories.map((story) => story['id'])).toEqual([V1_SIX_SEVEN_ID])
    expect((await readZipEntries(afterPath)).map((entry) => entry.name).sort()).toEqual([
      `images/${V1_SIX_SEVEN_ID}/0.png`,
      `images/${V1_SIX_SEVEN_ID}/1.png`,
      'manifest.json',
    ])

    // 备份恢复语义：旧包把已删故事原样带回，现存同 id 故事跳过。
    await importLibrary(app, page, backupPath)
    await expectImportDone(page, '导入 1 篇 · 跳过 1 篇 · 失败 0 篇')
    await backToLibrary(page)
    await expect(page.getByTestId('story-card')).toHaveCount(2)
    expect(existsSync(path.join(userDataDir, 'illustrations', V1_EIGHT_TEN_ID, '0.png'))).toBe(true)

    await page.getByTestId('story-card').filter({ hasText: V1_EIGHT_TEN_TITLE }).click()
    await expect(page.getByTestId('reader-view')).toBeVisible()
    await expect(page.locator('.reader-meta')).toContainText('8–10 岁')

    // 无墓碑：仍然只有三张原始表，恢复后的旧值不变。
    const restored = readLiveLibrary(userDataDir)
    expect(restored.stories.size).toBe(2)
    expect(restored.tables).toEqual(['settings', 'stories', 'story_illustrations'])
    expect(restored.stories.get(V1_EIGHT_TEN_ID)).toEqual({
      id: V1_EIGHT_TEN_ID,
      ageBand: '8-10',
      promptVersion: '1',
      wordCount: V1_EIGHT_TEN_WORD_COUNT,
      preferredTags: null,
    })
  })
})

test('v1 升级回归 C：v1.0 旧导出包（无方向、含 8–10、未知字段）可导入', async ({ harness }) => {
  const { app, page, tmpDir } = harness
  const legacyStoryId = 'legacy-package-story'
  const legacyTitle = '旧包里的飞猪'
  const zipPath = exportPathIn(tmpDir, 'legacy-v1-package.zip')
  const legacyStory = {
    id: legacyStoryId,
    created_at: '2026-04-18T10:00:00.000Z',
    age_band: '8-10',
    mode: 'inspiration',
    inspiration: '一只想学飞的小猪',
    seed: null,
    title: legacyTitle,
    one_liner: '小猪用一只红气球飞上了屋顶。',
    paragraphs: ['小猪阿圆捡到一只红气球。', '它真的飞上了屋顶。', '小猫在屋顶上笑。'],
    visual_anchor: '圆滚滚的小猪，背着一只红气球',
    main_tag: '好奇心',
    sub_tags: ['勇气'],
    ending_form: '转化式',
    word_count: 999,
    text_model: 'deepseek-v4-flash',
    image_model: 'wan2.7-image',
    prompt_version: '1',
    self_check: { scores: { ageFit: 5 }, weakest: '回味' },
    protagonist_type: 'human',
    future_story_field: { nested: true },
    illustrations: [
      {
        scene_index: 0,
        after_paragraph: 2,
        description: '小猪背着红气球飞上屋顶',
        file: `images/${legacyStoryId}/0.png`,
      },
    ],
  }
  await writeZipEntries(zipPath, [
    {
      name: 'manifest.json',
      bytes: Buffer.from(
        JSON.stringify(
          {
            format_version: 1,
            app: 'storiette-factory',
            app_version: '1.0.0',
            exported_at: '2026-04-19T00:00:00.000Z',
            future_top_level: { note: '旧应用忽略' },
            stories: [legacyStory],
          },
          null,
          2,
        ),
        'utf8',
      ),
    },
    { name: `images/${legacyStoryId}/0.png`, bytes: readImageFixture() },
  ])

  await openSettings(page)
  await importLibrary(app, page, zipPath)
  await expectImportDone(page, '导入 1 篇 · 跳过 0 篇 · 失败 0 篇')

  await backToLibrary(page)
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  // 导入重算字数（正文 26 字），旧 8–10 不按新硬边界校验或标记失败。
  expect((await listStories(page)).map((story) => story.wordCount)).toEqual([26])

  await page.getByTestId('story-card').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.locator('.reader-meta')).toContainText('8–10 岁')
  await page.getByTestId('reader-back').click()

  // 重新导出：未知字段不外溢，格式版本仍是 1，方向仍为缺省。
  const reexportPath = exportPathIn(tmpDir, 'legacy-reexport.zip')
  await openSettings(page)
  await exportLibrary(app, page, reexportPath)
  const manifest = (await readManifestJson(reexportPath)) as unknown as ManifestLike
  expect(manifest.format_version).toBe(1)
  const story = manifestStory(manifest, legacyStoryId)
  expect(story).toMatchObject({
    title: legacyTitle,
    age_band: '8-10',
    prompt_version: '1',
    word_count: 26,
  })
  expect(story).not.toHaveProperty('preferred_tags')
  expect(story).not.toHaveProperty('protagonist_type')
  expect(story).not.toHaveProperty('future_story_field')
})
