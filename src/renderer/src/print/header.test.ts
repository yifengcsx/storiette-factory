import { describe, expect, it } from 'vitest'
import { buildPrintPageStyle, escapeCssString, truncateHeaderTitle } from './header'

describe('truncateHeaderTitle', () => {
  it('20 个码点以内原样返回', () => {
    const title = '一二三四五六七八九十一二三四五六七八九十'

    expect(Array.from(title)).toHaveLength(20)
    expect(truncateHeaderTitle(title)).toBe(title)
  })

  it('超过 20 个码点时截断为前 19 个字符加省略号', () => {
    const title = '一二三四五六七八九十一二三四五六七八九十多出来的一'

    expect(truncateHeaderTitle(title)).toBe('一二三四五六七八九十一二三四五六七八九…')
  })

  it('按 Unicode 码点而非 UTF-16 长度计数（emoji 代理对算 1 个）', () => {
    const title = '🌙'.repeat(20)
    const longer = '🌙'.repeat(21)

    expect(truncateHeaderTitle(title)).toBe(title)
    expect(truncateHeaderTitle(longer)).toBe(`${'🌙'.repeat(19)}…`)
  })
})

describe('escapeCssString', () => {
  it('反斜杠转义为两个反斜杠', () => {
    expect(escapeCssString('a\\b')).toBe('a\\\\b')
  })

  it('双引号转义', () => {
    expect(escapeCssString('他说"你好"')).toBe('他说\\"你好\\"')
  })

  it('换行转义为 CSS 十六进制转义且不留裸换行', () => {
    expect(escapeCssString('第一行\n第二行')).toBe('第一行\\A 第二行')
    expect(escapeCssString('a\r\nb')).toBe('a\\D \\A b')
  })

  it('先转义反斜杠再转义引号，避免二次转义错位', () => {
    expect(escapeCssString('\\"')).toBe('\\\\\\"')
  })

  it('转义 <，防止标题里的 </style> 提前关闭注入的样式标签', () => {
    expect(escapeCssString('</style><script>')).toBe('\\3C /style>\\3C script>')
  })
})

describe('buildPrintPageStyle', () => {
  it('页眉左侧注入《标题》字面量，右侧品牌，页脚计数器', () => {
    const style = buildPrintPageStyle('屋顶上的灯笼')

    expect(style).toContain('content: "《屋顶上的灯笼》"')
    expect(style).toContain('content: "小故事工坊"')
    expect(style).toContain('content: "第 " counter(page) " 页 / 共 " counter(pages) " 页"')
    expect(style).toContain('@top-left')
    expect(style).toContain('@top-right')
    expect(style).toContain('@bottom-center')
  })

  it('首页隐藏页眉', () => {
    const style = buildPrintPageStyle('屋顶上的灯笼')
    const firstPageRule = style.slice(style.indexOf('@page :first'))

    expect(firstPageRule).toContain('@top-left { content: none; }')
    expect(firstPageRule).toContain('@top-right { content: none; }')
  })

  it('长标题在页眉中截断，样式里的字面量已做 CSS 转义', () => {
    const style = buildPrintPageStyle('他说"一\\二"\n这是超过二十个字符的标题内容')

    expect(style).toContain('content: "《他说\\"一\\\\二\\"\\A 这是超过二十个字符的标…》"')
  })
})
