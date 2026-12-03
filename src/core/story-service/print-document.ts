import type { PrintBlock, PrintDocument, PrintMeta, StoryDetail } from '../contracts/types'

/**
 * `StoryDetail` → `PrintDocument` 的纯投影（spec §6.1、票据 23）。
 *
 * 段落按 0..n-1 输出；`afterParagraph`（1 起）紧跟对应段落之后插入插图，
 * 同一锚点理论上至多一张（schema 唯一约束）。不生成拼音，由打印视图/注音器
 * 负责；这里只回显 `includePinyin`。
 */
export function buildPrintDocument(detail: StoryDetail, includePinyin: boolean): PrintDocument {
  const imagesByAnchor = new Map<number, StoryDetail['images']>()
  for (const image of detail.images) {
    const bucket = imagesByAnchor.get(image.afterParagraph) ?? []
    bucket.push(image)
    imagesByAnchor.set(image.afterParagraph, bucket)
  }

  const blocks: PrintBlock[] = []
  detail.paragraphs.forEach((text, paragraphIndex) => {
    blocks.push({ kind: 'paragraph', paragraphIndex, text })
    const anchored = imagesByAnchor.get(paragraphIndex + 1)
    if (anchored === undefined) {
      return
    }
    for (const image of [...anchored].sort((left, right) => left.sceneIndex - right.sceneIndex)) {
      blocks.push({
        kind: 'illustration',
        sceneIndex: image.sceneIndex,
        afterParagraph: image.afterParagraph,
        url: image.url,
      })
    }
  })

  const meta: PrintMeta = {
    ageBand: detail.ageBand,
    tags: [detail.mainTag, ...detail.subTags],
    wordCount: detail.wordCount,
    createdAt: detail.createdAt,
  }

  return {
    title: detail.title,
    meta,
    includePinyin,
    blocks,
  }
}
