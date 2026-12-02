export const STORY_IMAGE_SCHEME = 'storiette-image'

/**
 * 渲染层访问插图的唯一形式：`storiette-image://<storyId>/<fileName>`（spec §5.3）。
 *
 * core 只产出 URL，不接触绝对路径；协议解析与越界校验在 main（25 号票）。
 */
export function storyImageUrl(storyId: string, fileName: string): string {
  return `${STORY_IMAGE_SCHEME}://${encodeURIComponent(storyId)}/${encodeURIComponent(fileName)}`
}
