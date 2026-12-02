import { describe, expect, it } from 'vitest'
import {
  BANNED_NARRATIVE_PHRASES,
  BANNED_UNCONDITIONAL_PHRASES,
  stripQuotedDialogue,
} from './banned-phrases'

describe('禁用句式常量', () => {
  it('三条叙事句式与 spec §4.3 第 7 条一致', () => {
    expect([...BANNED_NARRATIVE_PHRASES]).toEqual([
      '这个故事告诉我们',
      '这个故事教会我们',
      '我们应该',
    ])
  })

  it('「小朋友们要」单独全文匹配，不受引号剥离保护', () => {
    expect([...BANNED_UNCONDITIONAL_PHRASES]).toEqual(['小朋友们要'])
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(BANNED_NARRATIVE_PHRASES)).toBe(true)
    expect(Object.isFrozen(BANNED_UNCONDITIONAL_PHRASES)).toBe(true)
  })
})

describe('中文引号内对话剥离', () => {
  it.each([
    ['「」', '他说：「我们应该回家了。」', '他说：'],
    ['『』', '她说：『这个故事告诉我们。』', '她说：'],
    ['“”', '她说：“这个故事教会我们。”', '她说：'],
    ['‘’', '他说：‘小朋友们要乖。’', '他说：'],
  ])('剥离 %s 内的对话', (_kind, input, expected) => {
    expect(stripQuotedDialogue(input)).toBe(expected)
  })

  it('保留了引号外的叙事文本，只去掉引号内内容', () => {
    expect(stripQuotedDialogue('我们应该先回家，然后他说：「好吧。」')).toBe(
      '我们应该先回家，然后他说：',
    )
  })

  it('多段引号对话全部剥离', () => {
    expect(stripQuotedDialogue('「一」他停了一下『二』又说“三”。')).toBe('他停了一下又说。')
  })

  it('嵌套引号剥离后只留引号外文字', () => {
    expect(stripQuotedDialogue('他喊：「你们说“我们应该”了吗？」')).toBe('他喊：')
  })

  it('不成对的引号不剥离', () => {
    expect(stripQuotedDialogue('他说：「我们应该回家。')).toBe('他说：「我们应该回家。')
    expect(stripQuotedDialogue('我们说我们应该走。')).toBe('我们说我们应该走。')
  })

  it('无引号时原样返回', () => {
    expect(stripQuotedDialogue('小松鼠把围巾挂在树枝上。')).toBe('小松鼠把围巾挂在树枝上。')
  })
})
