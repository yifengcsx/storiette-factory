import { describe, expect, it } from 'vitest'
import type { SettingsView } from '@core/contracts'
import {
  UNCHANGED_KEY,
  assembleSettingsPatch,
  describeMissingSettings,
  archiveErrorText,
  draftFromView,
  hasDraftErrors,
  keyHintText,
  resolveKeyDraft,
  safeErrorMessage,
  settingsWarnings,
  summarizeExport,
  summarizeImport,
  validateSettingsDraft,
} from './settings-state'

function makeView(overrides: Partial<SettingsView> = {}): SettingsView {
  return {
    text: {
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4-flash',
      key: { configured: true, hint: '…ab12' },
      ...overrides.text,
    },
    image: {
      model: 'wan2.7-image',
      key: { configured: false, hint: '' },
      ...overrides.image,
    },
    reader: { fontSize: 'm', nightMode: false, pinyinVisible: true },
    studio: { lastAgeBand: '6-7' },
    secretStorage: 'available',
    ...overrides,
  }
}

describe('draftFromView', () => {
  it('只回填 Base URL 与模型名，密钥保持未改动且不回填任何密钥内容', () => {
    const view = makeView()

    const draft = draftFromView(view)

    expect(draft).toEqual({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4-flash',
      textKey: UNCHANGED_KEY,
      imageKey: UNCHANGED_KEY,
    })
    expect(JSON.stringify(draft)).not.toContain('ab12')
  })
})

describe('resolveKeyDraft', () => {
  it('输入框有新值时整体覆盖，优先于之前点过的清除', () => {
    expect(resolveKeyDraft('sk-new', false)).toEqual({ kind: 'replace', value: 'sk-new' })
    expect(resolveKeyDraft('sk-new', true)).toEqual({ kind: 'replace', value: 'sk-new' })
  })

  it('输入框为空且未点清除时视为未改动', () => {
    expect(resolveKeyDraft('', false)).toEqual(UNCHANGED_KEY)
  })

  it('点过清除且输入框为空时提交清除', () => {
    expect(resolveKeyDraft('', true)).toEqual({ kind: 'clear' })
  })
})

describe('assembleSettingsPatch', () => {
  it('未改动密钥时不带 apiKey，且补丁只含 text 与 image', () => {
    const patch = assembleSettingsPatch({
      baseUrl: '  https://api.deepseek.com/v1  ',
      model: ' deepseek-v4-flash ',
      textKey: UNCHANGED_KEY,
      imageKey: UNCHANGED_KEY,
    })

    expect(patch).toEqual({
      text: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-flash' },
      image: {},
    })
    expect(patch.reader).toBeUndefined()
    expect(patch.studio).toBeUndefined()
  })

  it('输入新值时文本与图像密钥都整体覆盖，并 trim 留白', () => {
    const patch = assembleSettingsPatch({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-v4-flash',
      textKey: { kind: 'replace', value: '  sk-text-new  ' },
      imageKey: { kind: 'replace', value: '  sk-image-new  ' },
    })

    expect(patch).toEqual({
      text: {
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-v4-flash',
        apiKey: 'sk-text-new',
      },
      image: { apiKey: 'sk-image-new' },
    })
  })

  it('点过清除时提交 null（只对清除的那一侧生效）', () => {
    const patch = assembleSettingsPatch({
      baseUrl: '',
      model: 'deepseek-v4-flash',
      textKey: { kind: 'clear' },
      imageKey: UNCHANGED_KEY,
    })

    expect(patch.text?.apiKey).toBeNull()
    expect(patch.image).toEqual({})
  })

  it('新值为空白时按「输入框为空」处理，不提交该字段', () => {
    const patch = assembleSettingsPatch({
      baseUrl: '',
      model: 'deepseek-v4-flash',
      textKey: { kind: 'replace', value: '   ' },
      imageKey: { kind: 'replace', value: '\t' },
    })

    expect(patch.text).not.toHaveProperty('apiKey')
    expect(patch.image).toEqual({})
  })
})
describe('validateSettingsDraft', () => {
  const validDraft = {
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-v4-flash',
    textKey: UNCHANGED_KEY,
    imageKey: UNCHANGED_KEY,
  }

  it('合法草稿没有任何错误', () => {
    expect(validateSettingsDraft(validDraft)).toEqual({})
    expect(hasDraftErrors(validateSettingsDraft(validDraft))).toBe(false)
  })

  it('Base URL 允许留空，但非空时只能是 http(s)', () => {
    expect(validateSettingsDraft({ ...validDraft, baseUrl: '' })).toEqual({})
    expect(validateSettingsDraft({ ...validDraft, baseUrl: '  ' })).toEqual({})

    const ftp = validateSettingsDraft({ ...validDraft, baseUrl: 'ftp://example.com/v1' })
    expect(ftp.baseUrl).toContain('http')
    expect(hasDraftErrors(ftp)).toBe(true)

    const garbage = validateSettingsDraft({ ...validDraft, baseUrl: 'api.deepseek.com/v1' })
    expect(garbage.baseUrl).toContain('http')
  })

  it('模型名不能为空或空白', () => {
    expect(validateSettingsDraft({ ...validDraft, model: '' }).model).toBeDefined()
    expect(validateSettingsDraft({ ...validDraft, model: '   ' }).model).toBeDefined()
  })

  it('输入的新密钥不能为空串，清除与未改动都不算错误', () => {
    const blank = validateSettingsDraft({
      ...validDraft,
      textKey: { kind: 'replace', value: '   ' },
      imageKey: { kind: 'replace', value: '' },
    })
    expect(blank.textKey).toContain('清除')
    expect(blank.imageKey).toContain('清除')

    const cleared = validateSettingsDraft({
      ...validDraft,
      textKey: { kind: 'clear' },
      imageKey: UNCHANGED_KEY,
    })
    expect(cleared).toEqual({})
  })

  it('多个字段同时出错时一次全部就地提示', () => {
    const errors = validateSettingsDraft({
      baseUrl: 'ftp://example.com',
      model: '',
      textKey: { kind: 'replace', value: '  ' },
      imageKey: { kind: 'replace', value: '  ' },
    })
    expect(Object.keys(errors).sort()).toEqual(['baseUrl', 'imageKey', 'model', 'textKey'])
  })
})

describe('describeMissingSettings', () => {
  it('按 details.missing 的字段顺序映射成中文缺项', () => {
    expect(
      describeMissingSettings({ missing: ['text.baseUrl', 'text.model', 'text.apiKey'] }),
    ).toBe('请先填写：Base URL、模型名、文本 API Key')
  })

  it('图像密钥缺项显示「百炼图像密钥」，重复项只出现一次', () => {
    expect(
      describeMissingSettings({ missing: ['image.dashscopeApiKey', 'image.dashscopeApiKey'] }),
    ).toBe('请先填写：百炼图像密钥')
  })

  it('details 缺失或形状不对时返回 null', () => {
    expect(describeMissingSettings(undefined)).toBeNull()
    expect(describeMissingSettings({})).toBeNull()
    expect(describeMissingSettings({ missing: 'text.baseUrl' })).toBeNull()
    expect(describeMissingSettings(null)).toBeNull()
  })

  it('未知字段不把内部键名泄露到界面', () => {
    const text = describeMissingSettings({ missing: ['text.unknown'] })
    expect(text).toBe('请先填写：相关设置项')
    expect(text).not.toContain('text.')
  })
})

describe('keyHintText', () => {
  it('已配置时只显示后端给出的尾号提示', () => {
    expect(keyHintText({ configured: true, hint: '…ab12' })).toBe('已配置（…ab12）')
  })

  it('未配置时显示未配置', () => {
    expect(keyHintText({ configured: false, hint: '' })).toBe('未配置')
  })
})

describe('settingsWarnings', () => {
  it('一切正常时没有常驻警告', () => {
    expect(settingsWarnings(makeView())).toEqual([])
  })

  it('密钥存储不可用时提示只存内存、每次启动需重输', () => {
    const warnings = settingsWarnings(makeView({ secretStorage: 'unavailable' }))
    expect(warnings).toHaveLength(1)
    expect(warnings[0]?.text).toContain('内存')
    expect(warnings[0]?.text).toContain('每次启动')
  })

  it('密钥不可读时视为未配置并提示重新输入', () => {
    const warnings = settingsWarnings(
      makeView({
        text: {
          baseUrl: '',
          model: '',
          key: { configured: false, hint: '', warning: 'unreadable' },
        },
        image: {
          model: 'wan2.7-image',
          key: { configured: false, hint: '', warning: 'unreadable' },
        },
      }),
    )
    expect(warnings.map((warning) => warning.id)).toEqual(['text-key', 'image-key'])
    for (const warning of warnings) {
      expect(warning.text).toContain('重新输入')
    }
  })

  it('存储不可用与两个密钥不可读可以同时出现', () => {
    const warnings = settingsWarnings(
      makeView({
        secretStorage: 'unavailable',
        text: {
          baseUrl: '',
          model: '',
          key: { configured: false, hint: '', warning: 'unreadable' },
        },
        image: {
          model: 'wan2.7-image',
          key: { configured: false, hint: '', warning: 'unreadable' },
        },
      }),
    )
    expect(warnings.map((warning) => warning.id)).toEqual(['storage', 'text-key', 'image-key'])
  })
})

describe('summarizeExport', () => {
  it('取消导出返回 null，不当作错误', () => {
    expect(summarizeExport({ status: 'cancelled' })).toBeNull()
  })

  it('完成时显示故事数、插图数与用户选择的保存路径', () => {
    const feedback = summarizeExport({
      status: 'done',
      storyCount: 3,
      illustrationCount: 5,
      filePath: '/Users/me/Desktop/storiette-library-20261203.zip',
    })

    expect(feedback).not.toBeNull()
    expect(feedback?.title).toBe('导出完成')
    expect(feedback?.lines).toEqual([
      '故事 3 篇 · 插图 5 张',
      '保存到 /Users/me/Desktop/storiette-library-20261203.zip',
    ])
  })
})

describe('summarizeImport', () => {
  it('取消导入返回 null，不当作错误', () => {
    expect(summarizeImport({ status: 'cancelled' })).toBeNull()
  })

  it('完成时分隔显示导入、跳过、失败与 warnings', () => {
    const feedback = summarizeImport({
      status: 'done',
      imported: 2,
      skipped: 1,
      failed: 1,
      warnings: ['第 3 篇：清单字段缺失'],
    })

    expect(feedback).not.toBeNull()
    expect(feedback?.counts).toBe('导入 2 篇 · 跳过 1 篇 · 失败 1 篇')
    expect(feedback?.warnings).toEqual(['第 3 篇：清单字段缺失'])
    expect(feedback?.refreshLibrary).toBe(true)
  })

  it('只跳过、没有新导入时不要求刷新书架', () => {
    const feedback = summarizeImport({
      status: 'done',
      imported: 0,
      skipped: 4,
      failed: 0,
      warnings: [],
    })

    expect(feedback?.refreshLibrary).toBe(false)
    expect(feedback?.counts).toBe('导入 0 篇 · 跳过 4 篇 · 失败 0 篇')
  })
})

describe('archiveErrorText', () => {
  it('导出失败给出可重试的中文文案', () => {
    expect(archiveErrorText('E_EXPORT_IO')).toContain('导出')
  })

  it('导入格式、版本与读取失败各有对应中文文案', () => {
    expect(archiveErrorText('E_IMPORT_FORMAT')).toContain('格式')
    expect(archiveErrorText('E_IMPORT_VERSION')).toContain('版本')
    expect(archiveErrorText('E_IMPORT_IO')).toContain('读取')
  })

  it('未知或空错误码退回通用中文，不泄露错误码', () => {
    const text = archiveErrorText(null)
    expect(text).not.toContain('E_')
    expect(text.length).toBeGreaterThan(0)
  })
})

describe('safeErrorMessage', () => {
  const fallback = '操作失败，请稍后重试。'

  it('后端已脱敏的中文消息原样展示', () => {
    expect(safeErrorMessage('网络错误（服务返回 503）', fallback)).toBe('网络错误（服务返回 503）')
  })

  it('空值、非字符串与空白串使用兜底文案', () => {
    expect(safeErrorMessage(undefined, fallback)).toBe(fallback)
    expect(safeErrorMessage(42, fallback)).toBe(fallback)
    expect(safeErrorMessage('   ', fallback)).toBe(fallback)
  })

  it('密文、密钥形状、绝对路径与堆栈一律换成兜底文案', () => {
    expect(safeErrorMessage('enc:v1:QUJDRA==', fallback)).toBe(fallback)
    expect(safeErrorMessage('key=sk-abcdef123456', fallback)).toBe(fallback)
    expect(safeErrorMessage('无法写入 /Users/me/Secret/story.txt', fallback)).toBe(fallback)
    expect(safeErrorMessage('Error: boom\n    at Object.<anonymous>', fallback)).toBe(fallback)
  })
})
