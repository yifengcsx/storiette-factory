import type { AgeBand } from '../contracts/types'
import { AGE_BANDS, HARD_WORD_COUNT } from '../rules/age-bands'
import { BANNED_NAMES } from '../rules/banned-names'
import {
  BANNED_NARRATIVE_PHRASES,
  BANNED_UNCONDITIONAL_PHRASES,
  stripQuotedDialogue,
} from '../rules/banned-phrases'
import { ENDING_FORMS, type EndingForm } from '../rules/endings'
import { THEME_TAGS } from '../rules/tags'
import type { Seed } from '../seed/types'
import { countCjkHan } from './cjk-count'
import { parseStoryJson, type JsonObject } from './parse-story-json'
import { collectSoftWarnings } from './soft-warnings'
import type { RawStoryOutput, RawStoryScene, ValidationIssue, ValidationResult } from './types'

/**
 * 九条硬校验的统一入口（spec §4.3；14 号票）。
 *
 * 顺序固定：JSON 解析 → 字段与类型 → 字数 → 标签 → 场景 → 自检 → 禁用句式
 * → 禁用专名 → 模式一致性。字段层失败时直接返回，避免在半成品上做语义判定；
 * 语义层各规则全部跑完再汇总，尽量一次给出完整诊断。
 */
export type ValidateStoryInput =
  | {
      readonly raw: string
      readonly ageBand: AgeBand
      readonly mode: 'inspiration'
    }
  | {
      readonly raw: string
      readonly ageBand: AgeBand
      readonly mode: 'surprise'
      /** spec §4.7 的种子对象（snake_case，与 15 号票 `Seed` 同形）。 */
      readonly seed: Seed
    }

/** 自检在字段层只要求是对象；四键与分数由第 6 条硬校验判定。 */
type StoryShape = Omit<RawStoryOutput, 'self_check'> & {
  self_check: JsonObject
}

interface ShapeResult {
  readonly story: StoryShape | null
  readonly issues: readonly ValidationIssue[]
}

/** 25 标签的单一来源来自 `rules/tags.ts`，校验端只读名称集合。 */
const THEME_TAG_NAMES: ReadonlySet<string> = new Set(THEME_TAGS.map((tag) => tag.name))

const SELF_CHECK_SCORE_KEYS = ['age_fit', 'aftertaste', 'childlike_language', 'structure'] as const
const SELF_CHECK_TEXT_KEYS = ['weakest', 'resemblance', 'adaptation_note'] as const
const SELF_CHECK_MIN_SCORE = 4
const SELF_CHECK_SCORE_RANGE = { min: 1, max: 5 }

export function validateStory(input: ValidateStoryInput): ValidationResult {
  const parsed = parseStoryJson(input.raw)
  if (!parsed.ok) {
    return { ok: false, issues: [parsed.issue] }
  }

  const shape = checkRequiredFields(parsed.value)
  if (shape.story === null) {
    return { ok: false, issues: shape.issues }
  }

  const issues: ValidationIssue[] = [
    ...checkWordCount(shape.story.paragraphs, input.ageBand),
    ...checkTags(shape.story),
    ...checkScenes(shape.story.scenes, shape.story.paragraphs.length),
    ...checkSelfCheck(shape.story.self_check),
    ...checkBannedPhrases(shape.story.paragraphs),
    ...checkBannedNames(shape.story),
    ...checkModeConsistency(shape.story.main_tag, input),
  ]

  return issues.length > 0
    ? { ok: false, issues }
    : {
        ok: true,
        warnings: collectSoftWarnings(
          shape.story,
          input.ageBand,
          input.mode === 'surprise' ? input.seed : undefined,
        ),
      }
}

function checkRequiredFields(value: JsonObject): ShapeResult {
  const issues: ValidationIssue[] = []

  const title = readNonEmptyString(value.title, 'title', 'TITLE_INVALID', issues)
  const oneLiner = readNonEmptyString(value.one_liner, 'one_liner', 'ONE_LINER_INVALID', issues)
  const paragraphs = readParagraphs(value.paragraphs, issues)
  const visualAnchor = readNonEmptyString(
    value.visual_anchor,
    'visual_anchor',
    'VISUAL_ANCHOR_INVALID',
    issues,
  )
  const mainTag = readNonEmptyString(value.main_tag, 'main_tag', 'MAIN_TAG_INVALID', issues)
  const subTags = readSubTags(value.sub_tags, issues)
  const endingForm = readEndingForm(value.ending_form, issues)
  const scenes = readScenes(value.scenes, issues)
  const selfCheck = readSelfCheck(value.self_check, issues)

  if (issues.length > 0) {
    return { story: null, issues }
  }

  if (
    title === null ||
    oneLiner === null ||
    paragraphs === null ||
    visualAnchor === null ||
    mainTag === null ||
    subTags === null ||
    endingForm === null ||
    scenes === null ||
    selfCheck === null
  ) {
    return { story: null, issues }
  }

  return {
    story: {
      title,
      one_liner: oneLiner,
      paragraphs,
      visual_anchor: visualAnchor,
      main_tag: mainTag,
      sub_tags: subTags,
      ending_form: endingForm,
      scenes,
      self_check: selfCheck,
    },
    issues: [],
  }
}

function readNonEmptyString(
  value: unknown,
  path: string,
  code: string,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    issues.push({ code, path, message: `${path} 必须是非空字符串。` })
    return null
  }
  return value
}

function readParagraphs(value: unknown, issues: ValidationIssue[]): string[] | null {
  if (!Array.isArray(value)) {
    issues.push({
      code: 'PARAGRAPHS_INVALID',
      path: 'paragraphs',
      message: 'paragraphs 必须是字符串数组。',
    })
    return null
  }

  let valid = true

  if (value.length < 3 || value.length > 12) {
    issues.push({
      code: 'PARAGRAPH_COUNT',
      path: 'paragraphs',
      message: `paragraphs 必须为 3–12 段，实际 ${value.length} 段。`,
      detail: value.length,
    })
    valid = false
  }

  value.forEach((paragraph, index) => {
    if (typeof paragraph !== 'string' || paragraph.trim().length === 0) {
      issues.push({
        code: 'PARAGRAPH_INVALID',
        path: `paragraphs[${index}]`,
        message: '段落必须是非空字符串。',
      })
      valid = false
    }
  })

  return valid ? (value as string[]) : null
}

function readSubTags(value: unknown, issues: ValidationIssue[]): string[] | null {
  if (!Array.isArray(value)) {
    issues.push({
      code: 'SUB_TAGS_INVALID',
      path: 'sub_tags',
      message: 'sub_tags 必须是字符串数组。',
    })
    return null
  }

  let valid = true

  if (value.length < 1 || value.length > 3) {
    issues.push({
      code: 'SUB_TAG_COUNT',
      path: 'sub_tags',
      message: `sub_tags 必须为 1–3 个，实际 ${value.length} 个。`,
      detail: value.length,
    })
    valid = false
  }

  value.forEach((tag, index) => {
    if (typeof tag !== 'string') {
      issues.push({
        code: 'SUB_TAG_INVALID',
        path: `sub_tags[${index}]`,
        message: '辅标签必须是字符串。',
      })
      valid = false
    }
  })

  return valid ? (value as string[]) : null
}

function readEndingForm(value: unknown, issues: ValidationIssue[]): string | null {
  if (typeof value !== 'string' || !isEndingForm(value)) {
    issues.push({
      code: 'ENDING_FORM_INVALID',
      path: 'ending_form',
      message: 'ending_form 必须是八种结局形态之一。',
    })
    return null
  }
  return value
}

function isEndingForm(value: string): value is EndingForm {
  return (ENDING_FORMS as readonly string[]).includes(value)
}

function readScenes(value: unknown, issues: ValidationIssue[]): RawStoryScene[] | null {
  if (!Array.isArray(value)) {
    issues.push({ code: 'SCENES_INVALID', path: 'scenes', message: 'scenes 必须是对象数组。' })
    return null
  }

  let valid = true

  if (value.length < 2 || value.length > 4) {
    issues.push({
      code: 'SCENE_COUNT',
      path: 'scenes',
      message: `scenes 必须为 2–4 个，实际 ${value.length} 个。`,
      detail: value.length,
    })
    valid = false
  }

  const scenes: RawStoryScene[] = []

  value.forEach((scene, index) => {
    if (!isPlainObject(scene)) {
      issues.push({
        code: 'SCENE_INVALID',
        path: `scenes[${index}]`,
        message: '插图场景必须是对象。',
      })
      valid = false
      return
    }

    const afterParagraph = scene.after_paragraph
    const description = scene.description
    const afterValid = typeof afterParagraph === 'number' && Number.isInteger(afterParagraph)
    const descriptionValid = typeof description === 'string' && description.trim().length > 0

    if (!afterValid) {
      issues.push({
        code: 'SCENE_AFTER_PARAGRAPH_INVALID',
        path: `scenes[${index}].after_paragraph`,
        message: 'after_paragraph 必须是整数。',
      })
      valid = false
    }

    if (!descriptionValid) {
      issues.push({
        code: 'SCENE_DESCRIPTION_INVALID',
        path: `scenes[${index}].description`,
        message: '插图描述必须是非空字符串。',
      })
      valid = false
    }

    if (afterValid && descriptionValid) {
      scenes.push({ after_paragraph: afterParagraph, description })
    }
  })

  return valid ? scenes : null
}

function readSelfCheck(value: unknown, issues: ValidationIssue[]): JsonObject | null {
  if (!isPlainObject(value)) {
    issues.push({
      code: 'SELF_CHECK_INVALID',
      path: 'self_check',
      message: 'self_check 必须是对象。',
    })
    return null
  }
  return value
}

function checkWordCount(
  paragraphs: readonly string[],
  ageBand: AgeBand,
): readonly ValidationIssue[] {
  const count = countCjkHan(paragraphs.join(''))

  if (count >= HARD_WORD_COUNT.min && count <= HARD_WORD_COUNT.max) {
    return []
  }

  const target = AGE_BANDS[ageBand].wordCount
  const direction = count < HARD_WORD_COUNT.min ? '低于' : '高于'

  return [
    {
      code: 'WORD_COUNT_RANGE',
      path: 'paragraphs',
      message: `字数 ${count} 字，${direction}硬边界 ${HARD_WORD_COUNT.min}–${HARD_WORD_COUNT.max}（目标 ${target.targetMin}–${target.targetMax}）。`,
      detail: count,
    },
  ]
}

function checkTags(story: StoryShape): readonly ValidationIssue[] {
  const issues: ValidationIssue[] = []

  if (!THEME_TAG_NAMES.has(story.main_tag)) {
    issues.push({
      code: 'TAG_UNKNOWN',
      path: 'main_tag',
      message: `main_tag「${story.main_tag}」不在 25 标签库。`,
      detail: story.main_tag,
    })
  }

  const seen = new Set<string>()

  story.sub_tags.forEach((tag, index) => {
    if (!THEME_TAG_NAMES.has(tag)) {
      issues.push({
        code: 'TAG_UNKNOWN',
        path: `sub_tags[${index}]`,
        message: `辅标签「${tag}」不在 25 标签库。`,
        detail: tag,
      })
    }

    if (seen.has(tag)) {
      issues.push({
        code: 'TAG_DUPLICATE',
        path: `sub_tags[${index}]`,
        message: `辅标签「${tag}」重复。`,
        detail: tag,
      })
    }
    seen.add(tag)

    if (tag === story.main_tag) {
      issues.push({
        code: 'TAG_MAIN_IN_SUB_TAGS',
        path: `sub_tags[${index}]`,
        message: `辅标签不得与主标签「${story.main_tag}」重复。`,
        detail: tag,
      })
    }
  })

  return issues
}

/**
 * 第 5 条只判范围、严格递增与互不相同；2–4 个的数量已由第 2 条字段层
 * （`SCENE_COUNT`）把关，这里不重复报同一个问题。
 */
function checkScenes(
  scenes: readonly RawStoryScene[],
  paragraphCount: number,
): readonly ValidationIssue[] {
  const issues: ValidationIssue[] = []

  scenes.forEach((scene, index) => {
    if (scene.after_paragraph < 1 || scene.after_paragraph > paragraphCount) {
      issues.push({
        code: 'SCENE_RANGE',
        path: `scenes[${index}].after_paragraph`,
        message: `after_paragraph=${scene.after_paragraph} 超出 1..${paragraphCount}。`,
        detail: scene.after_paragraph,
      })
    }

    const previous = scenes[index - 1]
    if (previous && scene.after_paragraph <= previous.after_paragraph) {
      issues.push({
        code: 'SCENE_ORDER',
        path: `scenes[${index}].after_paragraph`,
        message: `after_paragraph=${scene.after_paragraph}，必须严格递增且不同段（前一张=${previous.after_paragraph}）。`,
        detail: scene.after_paragraph,
      })
    }
  })

  return issues
}

function checkSelfCheck(selfCheck: JsonObject): readonly ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const scores = selfCheck.scores

  if (!isPlainObject(scores)) {
    issues.push({
      code: 'SELF_CHECK_SCORE_INVALID',
      path: 'self_check.scores',
      message: 'self_check.scores 必须是包含四维分数的对象。',
    })
  } else {
    for (const key of SELF_CHECK_SCORE_KEYS) {
      const score = scores[key]
      const path = `self_check.scores.${key}`

      if (
        typeof score !== 'number' ||
        !Number.isInteger(score) ||
        score < SELF_CHECK_SCORE_RANGE.min ||
        score > SELF_CHECK_SCORE_RANGE.max
      ) {
        issues.push({
          code: 'SELF_CHECK_SCORE_INVALID',
          path,
          message: `${key} 必须是 ${SELF_CHECK_SCORE_RANGE.min}–${SELF_CHECK_SCORE_RANGE.max} 的整数。`,
        })
      } else if (score < SELF_CHECK_MIN_SCORE) {
        issues.push({
          code: 'SELF_CHECK_SCORE_TOO_LOW',
          path,
          message: `${key}=${score}，每维必须 ≥${SELF_CHECK_MIN_SCORE} 分。`,
          detail: score,
        })
      }
    }
  }

  for (const key of SELF_CHECK_TEXT_KEYS) {
    const value = selfCheck[key]
    if (typeof value !== 'string' || value.trim().length === 0) {
      issues.push({
        code: 'SELF_CHECK_TEXT_INVALID',
        path: `self_check.${key}`,
        message: `${key} 必须是非空字符串。`,
      })
    }
  }

  const resemblance = selfCheck.resemblance
  if (
    typeof resemblance === 'string' &&
    resemblance.trim().length > 0 &&
    resemblance.trim() !== '无'
  ) {
    issues.push({
      code: 'SELF_CHECK_RESEMBLANCE_NOT_NONE',
      path: 'self_check.resemblance',
      message: `resemblance=「${resemblance}」，必须为「无」。`,
      detail: resemblance,
    })
  }

  return issues
}

function checkBannedPhrases(paragraphs: readonly string[]): readonly ValidationIssue[] {
  const issues: ValidationIssue[] = []

  paragraphs.forEach((paragraph, index) => {
    const path = `paragraphs[${index}]`
    const narrative = stripQuotedDialogue(paragraph)

    for (const phrase of BANNED_NARRATIVE_PHRASES) {
      if (narrative.includes(phrase)) {
        issues.push({
          code: 'BANNED_PHRASE',
          path,
          message: `正文命中禁用句式「${phrase}」。`,
          detail: phrase,
        })
      }
    }

    for (const phrase of BANNED_UNCONDITIONAL_PHRASES) {
      if (paragraph.includes(phrase)) {
        issues.push({
          code: 'BANNED_PHRASE',
          path,
          message: `命中禁用句式「${phrase}」（对话内也算）。`,
          detail: phrase,
        })
      }
    }
  })

  return issues
}

function checkBannedNames(story: StoryShape): readonly ValidationIssue[] {
  const targets: Array<{ readonly path: string; readonly text: string }> = [
    { path: 'title', text: story.title },
    ...story.paragraphs.map((text, index) => ({ path: `paragraphs[${index}]`, text })),
    { path: 'one_liner', text: story.one_liner },
    { path: 'visual_anchor', text: story.visual_anchor },
    ...story.scenes.map((scene, index) => ({
      path: `scenes[${index}].description`,
      text: scene.description,
    })),
  ]

  const issues: ValidationIssue[] = []

  for (const target of targets) {
    for (const name of BANNED_NAMES) {
      if (target.text.includes(name)) {
        issues.push({
          code: 'BANNED_NAME',
          path: target.path,
          message: `${target.path} 包含禁用专名「${name}」。`,
          detail: name,
        })
      }
    }
  }

  return issues
}

function checkModeConsistency(
  mainTag: string,
  input: ValidateStoryInput,
): readonly ValidationIssue[] {
  if (input.mode === 'inspiration' || mainTag === input.seed.main_tag) {
    return []
  }

  return [
    {
      code: 'MODE_TAG_MISMATCH',
      path: 'main_tag',
      message: `main_tag=${mainTag}，与随机种子主标签「${input.seed.main_tag}」不一致。`,
      detail: input.seed.main_tag,
    },
  ]
}

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
