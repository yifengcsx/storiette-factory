import { describe, expect, it } from 'vitest'
import { createPinyinAnnotator } from './annotator'
import { CUSTOM_PINYIN } from './custom-pinyin'

const annotator = createPinyinAnnotator()

function pinyinsOf(words: ReturnType<typeof annotator.annotate>): Array<string | null> {
  return words.flatMap((word) => word.chars.map((char) => char.pinyin))
}

describe('PinyinAnnotator 空输入', () => {
  it('空段落返回空数组', () => {
    expect(annotator.annotate('')).toEqual([])
  })
})

describe('PinyinAnnotator 基本结构', () => {
  it('汉字逐字返回带调符号的拼音，结构严格为 PinyinWord[]', () => {
    expect(annotator.annotate('妈')).toStrictEqual([
      { text: '妈', chars: [{ char: '妈', pinyin: 'mā' }] },
    ])
  })
})

describe('PinyinAnnotator 词组级覆盖', () => {
  it('词典词条整体成为词块，且「地」按词义读 de', () => {
    const words = annotator.annotate('小红慢慢地走过来')
    expect(words.map((word) => word.text)).toEqual(['小红', '慢慢地', '走过来'])
    expect(pinyinsOf(words)).toEqual(['xiǎo', 'hóng', 'màn', 'màn', 'de', 'zǒu', 'guò', 'lái'])
  })
})

describe('PinyinAnnotator 地/得结构助词', () => {
  it.each([
    ['慢慢地', ['màn', 'màn', 'de']],
    ['高兴地', ['gāo', 'xìng', 'de']],
    ['跑得', ['pǎo', 'de']],
    ['说得', ['shuō', 'de']],
    ['我得回家', ['wǒ', 'děi', 'huí', 'jiā']],
    ['得到了', ['dé', 'dào', 'le']],
  ])('%s 按词义注音', (text, expected) => {
    const words = annotator.annotate(text)
    expect(words.map((word) => word.text)).toEqual([text])
    expect(pinyinsOf(words)).toEqual(expected)
  })

  it('不因词组覆盖影响其他词义：土地/地方/得到/得意 保持原读音', () => {
    expect(pinyinsOf(annotator.annotate('土地'))).toEqual(['tǔ', 'dì'])
    expect(pinyinsOf(annotator.annotate('地方'))).toEqual(['dì', 'fāng'])
    expect(pinyinsOf(annotator.annotate('得到'))).toEqual(['dé', 'dào'])
    expect(pinyinsOf(annotator.annotate('得意'))).toEqual(['dé', 'yì'])
  })
})

describe('PinyinAnnotator 轻声词', () => {
  it.each([
    ['妈妈', ['mā', 'ma']],
    ['爸爸', ['bà', 'ba']],
    ['爷爷', ['yé', 'ye']],
    ['朋友', ['péng', 'you']],
    ['时候', ['shí', 'hou']],
    ['眼睛', ['yǎn', 'jing']],
    ['葡萄', ['pú', 'tao']],
    ['明白', ['míng', 'bai']],
    ['东西', ['dōng', 'xi']],
    ['衣服', ['yī', 'fu']],
  ])('%s 第二音节为轻声', (text, expected) => {
    expect(pinyinsOf(annotator.annotate(text))).toEqual(expected)
  })
})

describe('PinyinAnnotator 名词后缀、方位词与专名', () => {
  it.each([
    ['箱子', ['xiāng', 'zi']],
    ['石头', ['shí', 'tou']],
    ['我们', ['wǒ', 'men']],
    ['孩子们', ['hái', 'zi', 'men']],
    ['早上', ['zǎo', 'shang']],
    ['里面', ['lǐ', 'mian']],
    ['家里', ['jiā', 'li']],
    ['地上', ['dì', 'shang']],
    ['解缙', ['xiè', 'jìn']],
    ['曾国藩', ['zēng', 'guó', 'fān']],
    ['乐清', ['yuè', 'qīng']],
    ['台州', ['tāi', 'zhōu']],
  ])('%s 按词条注音', (text, expected) => {
    expect(pinyinsOf(annotator.annotate(text))).toEqual(expected)
  })
})

describe('PinyinAnnotator 儿化', () => {
  it.each([
    ['花儿', ['huā', 'r']],
    ['花儿开了', ['huā', 'r', 'kāi', 'le']],
    ['一会儿', ['yí', 'huì', 'r']],
    ['一点儿', ['yì', 'diǎn', 'r']],
    ['鸟儿', ['niǎo', 'r']],
  ])('%s 的「儿」注为 r，不显示 ér', (text, expected) => {
    expect(pinyinsOf(annotator.annotate(text))).toEqual(expected)
  })

  it.each([
    ['女儿', ['nǚ', 'ér']],
    ['儿童', ['ér', 'tóng']],
    ['儿子', ['ér', 'zi']],
    ['幼儿园', ['yòu', 'ér', 'yuán']],
  ])('非儿化的「儿」保持 ér：%s', (text, expected) => {
    expect(pinyinsOf(annotator.annotate(text))).toEqual(expected)
  })
})

describe('PinyinAnnotator 标点归属', () => {
  it('句末标点粘在前一词块内，标点不注音', () => {
    expect(annotator.annotate('妈妈，爸爸。')).toStrictEqual([
      {
        text: '妈妈，',
        chars: [
          { char: '妈', pinyin: 'mā' },
          { char: '妈', pinyin: 'ma' },
          { char: '，', pinyin: null },
        ],
      },
      {
        text: '爸爸。',
        chars: [
          { char: '爸', pinyin: 'bà' },
          { char: '爸', pinyin: 'ba' },
          { char: '。', pinyin: null },
        ],
      },
    ])
  })

  it('输入以标点开头时，标点单独成块且不注音', () => {
    const words = annotator.annotate('。你好')
    expect(words.map((word) => word.text)).toEqual(['。', '你好'])
    expect(pinyinsOf(words)).toEqual([null, 'nǐ', 'hǎo'])
  })

  it('不产生单独的句中标点词块，连续标点全部归属前一词', () => {
    const words = annotator.annotate('“你好！”他说。')
    expect(words.map((word) => word.text)).toEqual(['“', '你好！”', '他说。'])
    expect(words.flatMap((word) => word.chars).map((char) => char.pinyin)).toEqual([
      null,
      'nǐ',
      'hǎo',
      null,
      null,
      'tā',
      'shuō',
      null,
    ])
  })

  it('逗号、问号、分号、冒号、顿号、引号、括号、书名号、省略号、破折号都跳过注音', () => {
    const requiredPunctuation = new Set(Array.from('，。！？；：、（）《》〈〉「」『』【】“”‘’…—-'))
    const paragraph = '妈妈说：“好！”（真的吗？）《小书》；还有：这个、那个……——完。'
    const words = annotator.annotate(paragraph)

    expect(words.map((word) => word.text).join('')).toBe(paragraph)
    for (const word of words) {
      for (const char of word.chars) {
        if (requiredPunctuation.has(char.char)) {
          expect(char.pinyin, char.char).toBeNull()
        }
      }
    }
    expect(
      words.some((word) => Array.from(word.text).every((char) => requiredPunctuation.has(char))),
    ).toBe(false)
  })

  it('英文标点按非汉字段原样保留、不注音', () => {
    const words = annotator.annotate('你好, world!')
    expect(words.map((word) => word.text)).toEqual(['你好', ', world!'])
    expect(pinyinsOf(words)).toEqual(['nǐ', 'hǎo', ...Array<string | null>(8).fill(null)])
  })
})

describe('PinyinAnnotator 变调参数', () => {
  it('thirdTone 保持关闭：你好 不标 ní hǎo', () => {
    expect(pinyinsOf(annotator.annotate('你好'))).toEqual(['nǐ', 'hǎo'])
  })

  it('「一/不」变调保持开启：一天 yì tiān、不是 bú shì', () => {
    expect(pinyinsOf(annotator.annotate('一天'))).toEqual(['yì', 'tiān'])
    expect(pinyinsOf(annotator.annotate('不是'))).toEqual(['bú', 'shì'])
  })
})

describe('PinyinAnnotator 输出约定', () => {
  it('词块与字符只含约定字段，输出不是 HTML 字符串', () => {
    const words = annotator.annotate('妈妈，“花儿”开了。')
    for (const word of words) {
      expect(Object.keys(word).sort()).toEqual(['chars', 'text'])
      for (const char of word.chars) {
        expect(Object.keys(char).sort()).toEqual(['char', 'pinyin'])
      }
    }
    expect(JSON.stringify(words)).not.toContain('<')
  })

  it('词块 text 拼接等于输入，字符不丢失', () => {
    const paragraph = '小朋友们高兴地说：“花儿真好看！”'
    expect(
      annotator
        .annotate(paragraph)
        .map((word) => word.text)
        .join(''),
    ).toBe(paragraph)
  })

  it('同一输入重复调用稳定，多实例结果一致', () => {
    const paragraph = '小朋友们高兴地说：“花儿真好看！”'
    const other = createPinyinAnnotator()
    expect(annotator.annotate(paragraph)).toStrictEqual(annotator.annotate(paragraph))
    expect(other.annotate(paragraph)).toStrictEqual(annotator.annotate(paragraph))
  })
})

describe('PinyinAnnotator 性能', () => {
  it('800 字以上段落标注低于 50 ms 且字符无损', () => {
    const sentence = '春天来了，妈妈带着小明到公园里散步。'
    const paragraph = sentence.repeat(45)
    expect(Array.from(paragraph).length).toBeGreaterThanOrEqual(800)

    annotator.annotate(paragraph)
    const startedAt = performance.now()
    const words = annotator.annotate(paragraph)
    const elapsed = performance.now() - startedAt

    expect(words.map((word) => word.text).join('')).toBe(paragraph)
    expect(elapsed).toBeLessThan(50)
  })
})

describe('PinyinAnnotator 词典数据', () => {
  it('每个登记词条都能完整注音：字符数一致且无 null', () => {
    for (const [word, syllables] of Object.entries(CUSTOM_PINYIN)) {
      expect(Array.from(word).length, word).toBeGreaterThan(1)
      const chars = annotator.annotate(word).flatMap((entry) => entry.chars)
      expect(chars.map((char) => char.char).join(''), word).toBe(word)
      expect(chars.length, word).toBe(Array.from(word).length)
      expect(
        chars.map((char) => char.pinyin),
        word,
      ).not.toContain(null)
      expect(syllables.split(' ').length, word).toBe(chars.length)
    }
  })
})

describe('PinyinAnnotator 生僻字', () => {
  it.each(['㸚', '𠮷'])('%s 的 pinyin 为 null，不是空字符串', (char) => {
    const words = annotator.annotate(char)
    expect(words).toStrictEqual([{ text: char, chars: [{ char, pinyin: null }] }])
  })

  it('生僻字夹在汉字中不丢字符，其他字正常注音', () => {
    const words = annotator.annotate('他㸚你')
    expect(words.map((word) => word.text).join('')).toBe('他㸚你')
    expect(pinyinsOf(words)).toEqual(['tā', null, 'nǐ'])
  })
})

describe('PinyinAnnotator 数字与英文', () => {
  it('连续非汉字段原样保留、逐字 pinyin 为 null、字符不丢', () => {
    const paragraph = '小明有 3 apples，2026 年见。'
    const words = annotator.annotate(paragraph)

    expect(words.map((word) => word.text)).toEqual(['小明有', ' 3 apples，2026 ', '年见。'])
    expect(words.map((word) => word.text).join('')).toBe(paragraph)
    expect(words[1].chars.every((char) => char.pinyin === null)).toBe(true)
    expect(pinyinsOf(words)).toEqual([
      'xiǎo',
      'míng',
      'yǒu',
      ...Array<string | null>(15).fill(null),
      'nián',
      'jiàn',
      null,
    ])
  })
})
