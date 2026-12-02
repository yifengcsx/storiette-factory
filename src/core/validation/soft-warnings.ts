import type { AgeBand } from '../contracts/types'
import { AGE_BANDS } from '../rules/age-bands'
import type { Seed } from '../seed/types'
import { countCjkHan } from './cjk-count'
import type { RawStoryOutput, SoftWarning } from './types'

/**
 * 软提示（spec §4.2、§4.3 软提示段；14 号票决定 5）。
 *
 * 只记录、不重写，也不参与 `ok` 判定；长度按 Unicode 码点计。
 * 句长与用字圈层等分龄规则只在这里提示，避免硬校验过度约束模型。
 */
export const SOFT_LENGTH_LIMITS = Object.freeze({
  titleMax: 15,
  oneLinerMin: 20,
  oneLinerMax: 40,
  visualAnchorMax: 120,
  sceneDescriptionMin: 60,
  sceneDescriptionMax: 120,
})

/** 软提示只需要正文相关字段；`StoryShape` 可直接传入。 */
export type SoftWarningStory = Pick<
  RawStoryOutput,
  'title' | 'one_liner' | 'paragraphs' | 'visual_anchor' | 'scenes'
>

const SENTENCE_TERMINATOR = /[。！？!?…]+/u

const SEED_PRESENCE_FIELDS = [
  { key: 'character', label: '角色', code: 'SEED_CHARACTER_MISSING' },
  { key: 'scene', label: '场景', code: 'SEED_SCENE_MISSING' },
  { key: 'object', label: '物件', code: 'SEED_OBJECT_MISSING' },
] as const

export function collectSoftWarnings(
  story: SoftWarningStory,
  ageBand: AgeBand,
  seed?: Seed,
): SoftWarning[] {
  const warnings: SoftWarning[] = []
  const band = AGE_BANDS[ageBand]

  const titleLength = countCodePoints(story.title)
  if (titleLength > SOFT_LENGTH_LIMITS.titleMax) {
    warnings.push({
      code: 'TITLE_LENGTH',
      path: 'title',
      message: `标题 ${titleLength} 字，超过建议的 ${SOFT_LENGTH_LIMITS.titleMax} 字。`,
      detail: titleLength,
    })
  }

  const oneLinerLength = countCodePoints(story.one_liner)
  if (
    oneLinerLength < SOFT_LENGTH_LIMITS.oneLinerMin ||
    oneLinerLength > SOFT_LENGTH_LIMITS.oneLinerMax
  ) {
    warnings.push({
      code: 'ONE_LINER_LENGTH',
      path: 'one_liner',
      message: `one_liner ${oneLinerLength} 字，不在建议的 ${SOFT_LENGTH_LIMITS.oneLinerMin}–${SOFT_LENGTH_LIMITS.oneLinerMax} 字。`,
      detail: oneLinerLength,
    })
  }

  const anchorLength = countCodePoints(story.visual_anchor)
  if (anchorLength > SOFT_LENGTH_LIMITS.visualAnchorMax) {
    warnings.push({
      code: 'VISUAL_ANCHOR_LENGTH',
      path: 'visual_anchor',
      message: `visual_anchor ${anchorLength} 字，超过建议的 ${SOFT_LENGTH_LIMITS.visualAnchorMax} 字。`,
      detail: anchorLength,
    })
  }

  story.scenes.forEach((scene, index) => {
    const length = countCodePoints(scene.description)
    if (
      length < SOFT_LENGTH_LIMITS.sceneDescriptionMin ||
      length > SOFT_LENGTH_LIMITS.sceneDescriptionMax
    ) {
      warnings.push({
        code: 'SCENE_DESCRIPTION_LENGTH',
        path: `scenes[${index}].description`,
        message: `插图描述 ${length} 字，不在建议的 ${SOFT_LENGTH_LIMITS.sceneDescriptionMin}–${SOFT_LENGTH_LIMITS.sceneDescriptionMax} 字。`,
        detail: length,
      })
    }
  })

  const wordCount = countCjkHan(story.paragraphs.join(''))
  if (wordCount < band.wordCount.targetMin || wordCount > band.wordCount.targetMax) {
    warnings.push({
      code: 'WORD_COUNT_TARGET',
      path: 'paragraphs',
      message: `字数 ${wordCount} 字，偏离 ${band.label} 目标 ${band.wordCount.targetMin}–${band.wordCount.targetMax} 字。`,
      detail: wordCount,
    })
  }

  const average = averageSentenceLength(story.paragraphs)
  if (
    average !== null &&
    (average < band.sentence.averageMin || average > band.sentence.averageMax)
  ) {
    warnings.push({
      code: 'SENTENCE_LENGTH_AVERAGE',
      path: 'paragraphs',
      message: `平均句长 ${average.toFixed(1)} 字，偏离 ${band.label} 的 ${band.sentence.averageMin}–${band.sentence.averageMax} 字。`,
      detail: Number(average.toFixed(1)),
    })
  }

  if (seed) {
    warnings.push(...collectSeedWarnings(story.paragraphs, seed))
  }

  return warnings
}

function collectSeedWarnings(paragraphs: readonly string[], seed: Seed): SoftWarning[] {
  const text = paragraphs.join('')
  const warnings: SoftWarning[] = []

  for (const field of SEED_PRESENCE_FIELDS) {
    const value = seed[field.key]
    if (value.trim().length === 0 || text.includes(value)) {
      continue
    }

    warnings.push({
      code: field.code,
      path: 'paragraphs',
      message: `种子${field.label}「${value}」未在正文出现（可温和再解释）。`,
      detail: value,
    })
  }

  return warnings
}

/** 中文句读切句后按汉字数取平均；没有可计数句子时返回 null。 */
function averageSentenceLength(paragraphs: readonly string[]): number | null {
  const lengths = paragraphs
    .flatMap((paragraph) => paragraph.split(SENTENCE_TERMINATOR))
    .map((sentence) => countCjkHan(sentence))
    .filter((length) => length > 0)

  if (lengths.length === 0) {
    return null
  }

  return lengths.reduce((sum, length) => sum + length, 0) / lengths.length
}

function countCodePoints(text: string): number {
  return Array.from(text).length
}
