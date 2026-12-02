import { describe, expect, it } from 'vitest'
import { STORY_IMAGE_SCHEME, storyImageUrl } from './urls'

describe('storyImageUrl', () => {
  it('生成 storiette-image://<storyId>/<fileName>（spec §5.3）', () => {
    expect(storyImageUrl('abc', '0.png')).toBe('storiette-image://abc/0.png')
    expect(STORY_IMAGE_SCHEME).toBe('storiette-image')
  })

  it('对两段做百分号编码，越界字符不原样进入 URL', () => {
    expect(storyImageUrl('a/b', 'x y.png')).toBe('storiette-image://a%2Fb/x%20y.png')
  })
})
