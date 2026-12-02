import { describe, expect, it } from 'vitest'
import { defaultPdfFileName, sanitizeFileNameTitle } from './file-name'

describe('defaultPdfFileName', () => {
  it('默认「小故事工坊-<标题>.pdf」', () => {
    expect(defaultPdfFileName('屋顶上的灯笼')).toBe('小故事工坊-屋顶上的灯笼.pdf')
  })

  it('文件系统非法字符 \\/:*?"<>| 替换为下划线', () => {
    expect(defaultPdfFileName('a/b:c*d?e"f<g>h|i\\j')).toBe('小故事工坊-a_b_c_d_e_f_g_h_i_j.pdf')
  })

  it('空标题回退「未命名」', () => {
    expect(defaultPdfFileName('   ')).toBe('小故事工坊-未命名.pdf')
  })
})

describe('sanitizeFileNameTitle', () => {
  it('去掉首尾空白并替换非法字符', () => {
    expect(sanitizeFileNameTitle('  月/亮  ')).toBe('月_亮')
  })

  it('只含非法字符时保留替换结果，不额外回退', () => {
    expect(sanitizeFileNameTitle('///')).toBe('___')
  })
})
