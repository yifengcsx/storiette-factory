import type { Clock, IllustrationStore, StoryRepository } from '../contracts/ports'
import type { CreativeSeed, StoryIllustration, StoryRecord, StorySummary } from '../contracts/types'
import { storyImageUrl } from '../contracts/urls'
import type { Logger } from '../logging/logger'
import { PROMPT_VERSION } from '../prompt/system-prompt'
import type { Seed } from '../seed/types'
import { countCjkHan } from '../validation/cjk-count'
import type { RawStoryOutput } from '../validation/types'
import { readyScenes } from './illustration-runner'
import type { NormalizedGenerateInput, SceneSlot } from './session'

/** spec §5.2：v1 图像模型固定。 */
export const IMAGE_MODEL = 'wan2.7-image'

export interface SaveStoryDeps {
  store: IllustrationStore
  repository: StoryRepository
  clock: Clock
  logger: Logger
}

export interface SaveStoryParams {
  storyId: string
  raw: RawStoryOutput
  input: NormalizedGenerateInput
  seed: Seed | null
  textModel: string
  scenes: readonly SceneSlot[]
}

export interface SaveStoryResult {
  story: StoryRecord
  illustrations: StoryIllustration[]
  summary: StorySummary
}

/**
 * 成品入库（spec §2.3、§6.1）：
 *
 * 先把 ready 临时图移入最终目录，再单事务插入故事与插图行；DB 失败时删除
 * 刚移入的目录，绝不留下「有图无行」或「有行无图」。
 * 只保存 ready 插图；skipped 不落行。`created_at` 取成品完成时刻。
 */
export async function saveStory(
  deps: SaveStoryDeps,
  params: SaveStoryParams,
): Promise<SaveStoryResult> {
  const ready = readyScenes(params.scenes)
  const promoted = await deps.store.promote(
    params.storyId,
    ready.map((scene) => scene.temp),
  )

  const createdAt = deps.clock.now().toISOString()
  const wordCount = countCjkHan(params.raw.paragraphs.join(''))
  const story: StoryRecord = {
    id: params.storyId,
    createdAt,
    ageBand: params.input.ageBand,
    mode: params.input.mode,
    inspiration: params.input.inspiration,
    seed: toCreativeSeed(params.seed),
    title: params.raw.title,
    oneLiner: params.raw.one_liner,
    paragraphs: [...params.raw.paragraphs],
    visualAnchor: params.raw.visual_anchor,
    mainTag: params.raw.main_tag,
    subTags: [...params.raw.sub_tags],
    endingForm: params.raw.ending_form,
    wordCount,
    preferredTags:
      params.input.preferredTags === null ? null : [...params.input.preferredTags],
    textModel: params.textModel,
    imageModel: IMAGE_MODEL,
    promptVersion: PROMPT_VERSION,
    selfCheck: {
      scores: {
        ageFit: params.raw.self_check.scores.age_fit,
        aftertaste: params.raw.self_check.scores.aftertaste,
        childlikeLanguage: params.raw.self_check.scores.childlike_language,
        structure: params.raw.self_check.scores.structure,
      },
      weakest: params.raw.self_check.weakest,
      resemblance: params.raw.self_check.resemblance,
      adaptationNote: params.raw.self_check.adaptation_note,
    },
  }

  const promotedByScene = new Map(promoted.map((item) => [item.sceneIndex, item]))
  const illustrations: StoryIllustration[] = ready.map((scene) => {
    const file = promotedByScene.get(scene.sceneIndex)
    if (file === undefined) {
      throw new Error(`插图 ${scene.sceneIndex} 未成功移入最终目录`)
    }
    return {
      storyId: params.storyId,
      sceneIndex: scene.sceneIndex,
      afterParagraph: scene.afterParagraph,
      description: scene.description,
      fileName: file.fileName,
    }
  })

  try {
    await deps.repository.insertStory(story, illustrations)
  } catch (error) {
    try {
      await deps.store.deleteFinal(params.storyId)
    } catch (cleanupError) {
      deps.logger.error('story.save.cleanup-failed', {
        generationId: params.storyId,
        reason: cleanupError instanceof Error ? cleanupError.name : 'unknown',
      })
    }
    throw error
  }

  const cover = illustrations[0]
  if (cover === undefined) {
    // `ready` 已在调用方保证 ≥1；这里只防内部违约。
    throw new Error('没有可保存的插图')
  }

  const summary: StorySummary = {
    id: params.storyId,
    title: story.title,
    mainTag: story.mainTag,
    subTags: [...story.subTags],
    wordCount: story.wordCount,
    createdAt: story.createdAt,
    coverUrl: storyImageUrl(params.storyId, cover.fileName),
  }

  deps.logger.info('story.saved', {
    generationId: params.storyId,
    storyId: params.storyId,
    illustrations: illustrations.length,
    wordCount,
  })

  return { story, illustrations, summary }
}

function toCreativeSeed(seed: Seed | null): CreativeSeed | null {
  if (seed === null) {
    return null
  }
  return {
    mainTag: seed.main_tag,
    character: seed.character,
    scene: seed.scene,
    object: seed.object,
  }
}
