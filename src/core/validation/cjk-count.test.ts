import { describe, expect, it } from 'vitest'
import { countCjkHan } from './cjk-count'

describe('CJK 汉字计数', () => {
  it('只数汉字：标点、空格、数字、拉丁字母都不计', () => {
    expect(countCjkHan('小熊走了3步，ABC 好！')).toBe(6)
  })

  it('全角数字与全角标点不计', () => {
    expect(countCjkHan('第１页：一、二。')).toBe(4)
  })

  it('中文标点、引号与省略号不计', () => {
    expect(countCjkHan('「你好」『世界』——“再见”……')).toBe(6)
  })

  it('空串、空白与纯符号为 0', () => {
    expect(countCjkHan('')).toBe(0)
    expect(countCjkHan('  \n\t ')).toBe(0)
    expect(countCjkHan('ABC abc 123 !?，。')).toBe(0)
  })

  it('按码点统计扩展区汉字（UTF-16 双单元只算一个）', () => {
    expect('𠮷').toHaveLength(2)
    expect(countCjkHan('𠮷')).toBe(1)
    expect(countCjkHan('😀𠮷')).toBe(1)
  })

  it('普通中文句子逐个汉字计数', () => {
    expect(countCjkHan('小松鼠把围巾挂在树枝上。')).toBe(11)
  })
})
