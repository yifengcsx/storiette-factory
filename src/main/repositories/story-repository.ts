import type Database from 'better-sqlite3'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type { StoryRepository } from '@core/contracts/ports'
import type {
  AgeBand,
  CreativeSeed,
  GenerationMode,
  SelfCheck,
  StoryDetail,
  StoryIllustration,
  StoryRecord,
  StoryRecordWithIllustrations,
  StorySummary,
  StoryDigest,
} from '@core/contracts/types'
import { databaseError } from '../db/open-database'

/** `storiette-image://<storyId>/<fileName>` 由 25 号的自定义协议解析（spec §5.3）。 */
function imageUrl(storyId: string, fileName: string): string {
  return `storiette-image://${storyId}/${encodeURIComponent(fileName)}`
}

function notFoundError(): Error {
  return Object.assign(new Error('故事不存在'), serviceError(ERROR_CODES.notFound, '故事不存在'))
}

/** 已带契约错误码的异常原样上抛；其余 SQLite 异常收敛为 `E_DB`。 */
function throwDbFailure(error: unknown, message: string): never {
  const code = (error as { code?: string }).code
  if (code === ERROR_CODES.db || code === ERROR_CODES.notFound) {
    throw error
  }
  throw databaseError(message)
}

/** 坏 JSON 是数据损坏（E_DB），不静默跳过（17 号票实施要点）。 */
function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T
  } catch {
    throw databaseError('故事库数据损坏')
  }
}

function toSummary(row: SummaryRow): StorySummary {
  return {
    id: row.id,
    title: row.title,
    mainTag: row.main_tag,
    subTags: parseJson<string[]>(row.sub_tags_json),
    wordCount: row.word_count,
    createdAt: row.created_at,
    coverUrl: row.cover_file_name === null ? '' : imageUrl(row.id, row.cover_file_name),
  }
}

interface StoryRow {
  id: string
  created_at: string
  age_band: string
  mode: string
  inspiration: string | null
  seed_json: string | null
  title: string
  one_liner: string
  paragraphs_json: string
  visual_anchor: string
  main_tag: string
  sub_tags_json: string
  ending_form: string
  word_count: number
  text_model: string
  image_model: string
  prompt_version: string
  self_check_json: string
  preferred_tags_json: string | null
}

interface IllustrationRow {
  story_id: string
  scene_index: number
  after_paragraph: number
  description: string
  file_name: string
}

interface SummaryRow {
  id: string
  title: string
  main_tag: string
  sub_tags_json: string
  word_count: number
  created_at: string
  cover_file_name: string | null
}

interface DigestRow {
  title: string
  one_liner: string
  main_tag: string
  ending_form: string
}

interface ExportRow extends StoryRow {
  illustration_story_id: string | null
  illustration_scene_index: number | null
  illustration_after_paragraph: number | null
  illustration_description: string | null
  illustration_file_name: string | null
}

/**
 * `StoryRepository` 的 SQLite 实现（spec §2.1–2.3）。
 *
 * SQL 全部预编译；JSON 列以 `JSON.stringify` 写入、读取时解析。
 * 故事 id 按 TEXT 原样存取，不在仓储校验形状（22/25 号票负责导入校验）。
 */
export function createStoryRepository(db: Database.Database): StoryRepository {
  const insertStoryRow = db.prepare(
    `INSERT INTO stories (
      id, created_at, age_band, mode, inspiration, seed_json, title, one_liner,
      paragraphs_json, visual_anchor, main_tag, sub_tags_json, ending_form, word_count,
      text_model, image_model, prompt_version, self_check_json, preferred_tags_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const insertIllustrationRow = db.prepare(
    `INSERT INTO story_illustrations (story_id, scene_index, after_paragraph, description, file_name)
    VALUES (?, ?, ?, ?, ?)`,
  )
  const selectStory = db.prepare('SELECT * FROM stories WHERE id = ?')
  const selectIllustrations = db.prepare(
    `SELECT story_id, scene_index, after_paragraph, description, file_name
    FROM story_illustrations WHERE story_id = ? ORDER BY scene_index ASC`,
  )
  const selectStoryExists = db.prepare('SELECT 1 AS present FROM stories WHERE id = ?')
  const deleteStoryRow = db.prepare('DELETE FROM stories WHERE id = ?')
  const selectSummaries = db.prepare(
    `SELECT s.id, s.title, s.main_tag, s.sub_tags_json, s.word_count, s.created_at,
      (SELECT i.file_name FROM story_illustrations AS i
        WHERE i.story_id = s.id ORDER BY i.scene_index ASC LIMIT 1) AS cover_file_name
    FROM stories AS s
    WHERE (? IS NULL OR s.main_tag = ? OR EXISTS (
      SELECT 1 FROM json_each(s.sub_tags_json) AS tag WHERE tag.value = ?
    ))
    ORDER BY s.created_at DESC, s.id ASC`,
  )
  const selectRecentDigests = db.prepare(
    `SELECT title, one_liner, main_tag, ending_form FROM stories
    ORDER BY created_at DESC, id ASC LIMIT ?`,
  )
  const selectAllForExport = db.prepare(
    `SELECT s.*,
      i.story_id AS illustration_story_id,
      i.scene_index AS illustration_scene_index,
      i.after_paragraph AS illustration_after_paragraph,
      i.description AS illustration_description,
      i.file_name AS illustration_file_name
    FROM stories AS s
    LEFT JOIN story_illustrations AS i ON i.story_id = s.id
    ORDER BY s.created_at DESC, s.id ASC, i.scene_index ASC`,
  )

  const insertTransaction = db.transaction(
    (story: StoryRecord, illustrations: StoryIllustration[]) => {
      insertStoryRow.run(
        story.id,
        story.createdAt,
        story.ageBand,
        story.mode,
        story.inspiration,
        story.seed === null ? null : JSON.stringify(story.seed),
        story.title,
        story.oneLiner,
        JSON.stringify(story.paragraphs),
        story.visualAnchor,
        story.mainTag,
        JSON.stringify(story.subTags),
        story.endingForm,
        story.wordCount,
        story.textModel,
        story.imageModel,
        story.promptVersion,
        JSON.stringify(story.selfCheck),
        story.preferredTags === null ? null : JSON.stringify(story.preferredTags),
      )
      for (const illustration of illustrations) {
        insertIllustrationRow.run(
          illustration.storyId,
          illustration.sceneIndex,
          illustration.afterParagraph,
          illustration.description,
          illustration.fileName,
        )
      }
    },
  )

  function toStoryRecord(row: StoryRow): StoryRecord {
    return {
      id: row.id,
      createdAt: row.created_at,
      ageBand: row.age_band as AgeBand,
      mode: row.mode as GenerationMode,
      inspiration: row.inspiration,
      seed: row.seed_json === null ? null : parseJson<CreativeSeed>(row.seed_json),
      title: row.title,
      oneLiner: row.one_liner,
      paragraphs: parseJson<string[]>(row.paragraphs_json),
      visualAnchor: row.visual_anchor,
      mainTag: row.main_tag,
      subTags: parseJson<string[]>(row.sub_tags_json),
      endingForm: row.ending_form,
      wordCount: row.word_count,
      textModel: row.text_model,
      imageModel: row.image_model,
      promptVersion: row.prompt_version,
      preferredTags:
        row.preferred_tags_json === null ? null : parseJson<string[]>(row.preferred_tags_json),
      selfCheck: parseJson<SelfCheck>(row.self_check_json),
    }
  }

  return {
    async insertStory(story: StoryRecord, illustrations: StoryIllustration[]): Promise<void> {
      try {
        insertTransaction(story, illustrations)
      } catch (error) {
        throwDbFailure(error, '故事库写入失败')
      }
    },

    async list(query: { tag?: string }): Promise<StorySummary[]> {
      try {
        const tag = query.tag ?? null
        const rows = selectSummaries.all(tag, tag, tag) as SummaryRow[]
        return rows.map(toSummary)
      } catch (error) {
        throwDbFailure(error, '故事库读取失败')
      }
    },

    async load(storyId: string): Promise<StoryDetail> {
      try {
        const row = selectStory.get(storyId) as StoryRow | undefined
        if (row === undefined) {
          throw notFoundError()
        }
        const illustrationRows = selectIllustrations.all(storyId) as IllustrationRow[]
        const record = toStoryRecord(row)

        return {
          id: record.id,
          title: record.title,
          mainTag: record.mainTag,
          subTags: record.subTags,
          wordCount: record.wordCount,
          createdAt: record.createdAt,
          ageBand: record.ageBand,
          mode: record.mode,
          inspiration: record.inspiration,
          paragraphs: record.paragraphs,
          images: illustrationRows.map((illustration) => ({
            sceneIndex: illustration.scene_index,
            afterParagraph: illustration.after_paragraph,
            url: imageUrl(record.id, illustration.file_name),
          })),
        }
      } catch (error) {
        throwDbFailure(error, '故事库读取失败')
      }
    },

    async exists(storyId: string): Promise<boolean> {
      try {
        return selectStoryExists.get(storyId) !== undefined
      } catch (error) {
        throwDbFailure(error, '故事库读取失败')
      }
    },

    async deleteStory(storyId: string): Promise<void> {
      try {
        const result = deleteStoryRow.run(storyId)
        if (result.changes === 0) {
          throw notFoundError()
        }
      } catch (error) {
        throwDbFailure(error, '故事删除失败')
      }
    },

    async recent(limit: number): Promise<StoryDigest[]> {
      try {
        const rows = selectRecentDigests.all(limit) as DigestRow[]
        return rows.map((row) => ({
          title: row.title,
          oneLiner: row.one_liner,
          mainTag: row.main_tag,
          endingForm: row.ending_form,
        }))
      } catch (error) {
        throwDbFailure(error, '故事库读取失败')
      }
    },

    async listAllForExport(): Promise<StoryRecordWithIllustrations[]> {
      try {
        const rows = selectAllForExport.all() as ExportRow[]
        const records: StoryRecordWithIllustrations[] = []
        const byStoryId = new Map<string, StoryRecordWithIllustrations>()

        for (const row of rows) {
          let record = byStoryId.get(row.id)
          if (record === undefined) {
            record = { story: toStoryRecord(row), illustrations: [] }
            byStoryId.set(row.id, record)
            records.push(record)
          }
          if (
            row.illustration_story_id !== null &&
            row.illustration_scene_index !== null &&
            row.illustration_after_paragraph !== null &&
            row.illustration_description !== null &&
            row.illustration_file_name !== null
          ) {
            record.illustrations.push({
              storyId: row.illustration_story_id,
              sceneIndex: row.illustration_scene_index,
              afterParagraph: row.illustration_after_paragraph,
              description: row.illustration_description,
              fileName: row.illustration_file_name,
            })
          }
        }

        return records
      } catch (error) {
        throwDbFailure(error, '故事库读取失败')
      }
    },
  }
}
