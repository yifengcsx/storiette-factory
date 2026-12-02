import { describe, expect, it } from 'vitest'
import { suggestedPdfFileName } from './file-name'

describe('suggestedPdfFileName', () => {
  it('默认「小故事工坊-<标题>.pdf」', () => {
    expect(suggestedPdfFileName('屋顶上的灯笼')).toBe('小故事工坊-屋顶上的灯笼.pdf')
  })

  it('文件系统非法字符替换为下划线', () => {
    expect(suggestedPdfFileName('a/b:c*d?e"f<g>h|i\\j')).toBe('小故事工坊-a_b_c_d_e_f_g_h_i_j.pdf')
  })

  it('空标题回退「未命名」', () => {
    expect(suggestedPdfFileName('   ')).toBe('小故事工坊-未命名.pdf')
  })

  it('去掉标题首尾空白', () => {
    expect(suggestedPdfFileName('  月亮  ')).toBe('小故事工坊-月亮.pdf')
  })
})
