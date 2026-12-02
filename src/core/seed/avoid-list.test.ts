import { describe, expect, it } from 'vitest'
import { AVOID_LIST_LIMIT, buildAvoidList } from './avoid-list'
import type { RecentStoryForDedup } from './types'

function recentStory(overrides: Partial<RecentStoryForDedup> = {}): RecentStoryForDedup {
  return {
    title: '会发光的小石头',
    one_liner: '小松鼠捡到发光石头又送回夜空',
    main_tag: '分享',
    ending_form: '物件式',
    ...overrides,
  }
}

describe('避免清单投影', () => {
  it('每条恰投影 title/one_liner/main_tag/ending_form 四项', () => {
    const entries = buildAvoidList([recentStory()])

    expect(entries).toHaveLength(1)
    expect(entries[0]).toStrictEqual({
      title: '会发光的小石头',
      one_liner: '小松鼠捡到发光石头又送回夜空',
      main_tag: '分享',
      ending_form: '物件式',
    })
    expect(Object.keys(entries[0]!).sort()).toEqual([
      'ending_form',
      'main_tag',
      'one_liner',
      'title',
    ])
  })

  it('最多 5 条，按传入顺序取前 5 条且不排序', () => {
    const stories = Array.from({ length: 7 }, (_, index) =>
      recentStory({
        title: `第${index + 1}篇`,
        one_liner: `梗概${index + 1}`,
        main_tag: index % 2 === 0 ? '分享' : '勇气',
      }),
    )

    const entries = buildAvoidList(stories)

    expect(AVOID_LIST_LIMIT).toBe(5)
    expect(entries.map((entry) => entry.title)).toEqual([
      '第1篇',
      '第2篇',
      '第3篇',
      '第4篇',
      '第5篇',
    ])
  })

  it('空输入返回空数组', () => {
    expect(buildAvoidList([])).toEqual([])
  })

  it('不修改输入数组与条目，且返回新对象', () => {
    const stories = [recentStory(), recentStory({ title: '第二篇' })]
    const snapshot = JSON.parse(JSON.stringify(stories)) as RecentStoryForDedup[]

    const entries = buildAvoidList(stories)

    expect(stories).toEqual(snapshot)
    expect(stories).toHaveLength(2)
    expect(entries[0]).not.toBe(stories[0])

    entries[0]!.title = '被改名'
    expect(stories[0]!.title).toBe('会发光的小石头')
  })

  it('条目携带额外字段时也只投影四项，不泄露正文或密钥', () => {
    const story = {
      ...recentStory(),
      paragraphs: ['正文不应出现'],
      apiKey: 'sk-secret',
    } as RecentStoryForDedup

    const entries = buildAvoidList([story])

    expect(entries[0]).toStrictEqual({
      title: '会发光的小石头',
      one_liner: '小松鼠捡到发光石头又送回夜空',
      main_tag: '分享',
      ending_form: '物件式',
    })
  })
})
