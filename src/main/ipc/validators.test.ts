import { describe, expect, it } from 'vitest'
import type { ServiceError } from '@core/contracts'
import { validateInvokePayload } from './validators'

/** 断言校验器抛出统一形状的中文 `E_INVALID_INPUT`。 */
function expectInvalidInput(run: () => unknown, message: RegExp): void {
  try {
    run()
  } catch (error) {
    const failure = error as ServiceError
    expect(failure.code).toBe('E_INVALID_INPUT')
    expect(failure.message).toMatch(message)
    expect(Object.keys(failure)).not.toContain('stack')
    return
  }
  throw new Error('预期校验失败，但调用成功返回')
}

describe('story:generate 入参校验', () => {
  it('接受灵感模式合法输入，并 trim 灵感原文', () => {
    expect(
      validateInvokePayload('story:generate', {
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '  月亮上的小兔子  ',
        regenerate: true,
      }),
    ).toEqual({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '月亮上的小兔子',
      regenerate: true,
    })
  })

  it('随机惊喜模式缺省 regenerate 为 false，并忽略灵感字段', () => {
    expect(
      validateInvokePayload('story:generate', {
        ageBand: '8-9',
        mode: 'surprise',
        inspiration: '应被忽略',
      }),
    ).toEqual({ ageBand: '8-9', mode: 'surprise', regenerate: false })
  })

  it('拒绝只读旧值 8-10，错误消息列出三个新带', () => {
    expectInvalidInput(
      () => validateInvokePayload('story:generate', { ageBand: '8-10', mode: 'surprise' }),
      /年龄带只能是 6-7、8-9 或 10-12/,
    )
  })

  it('拒绝非对象与非法年龄带', () => {
    expectInvalidInput(() => validateInvokePayload('story:generate', null), /生成参数/)
    expectInvalidInput(
      () => validateInvokePayload('story:generate', { ageBand: '3-4', mode: 'surprise' }),
      /年龄带/,
    )
  })

  it('拒绝非法模式与非法 regenerate', () => {
    expectInvalidInput(
      () => validateInvokePayload('story:generate', { ageBand: '6-7', mode: 'random' }),
      /模式/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          regenerate: 'yes',
        }),
      /regenerate/,
    )
  })

  it('灵感模式要求 1–100 字（按 Unicode 码点计数）', () => {
    expectInvalidInput(
      () => validateInvokePayload('story:generate', { ageBand: '6-7', mode: 'inspiration' }),
      /灵感/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'inspiration',
          inspiration: '   ',
        }),
      /灵感/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'inspiration',
          inspiration: '雪'.repeat(101),
        }),
      /100/,
    )
  })

  it('随机惊喜接受主题方向：去重 1–3 个并透传', () => {
    expect(
      validateInvokePayload('story:generate', {
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['勇气', '勇气', '好奇心'],
      }),
    ).toEqual({
      ageBand: '6-7',
      mode: 'surprise',
      regenerate: false,
      preferredTags: ['勇气', '好奇心'],
    })
  })

  it('空数组视为无方向：输出不携带 preferredTags', () => {
    expect(
      validateInvokePayload('story:generate', {
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: [],
      }),
    ).toEqual({ ageBand: '6-7', mode: 'surprise', regenerate: false })
  })

  it('灵感模式忽略方向，但仍拒绝非法形状', () => {
    expect(
      validateInvokePayload('story:generate', {
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        preferredTags: ['勇气'],
      }),
    ).toEqual({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
      regenerate: false,
    })

    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'inspiration',
          inspiration: '一条红围巾',
          preferredTags: ['不存在的标签'],
        }),
      /25 个主题标签/,
    )
  })

  it('拒绝非法方向：非数组、未知标签、去重后超过 3 个', () => {
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          preferredTags: '勇气',
        }),
      /主题方向必须是数组/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          preferredTags: ['不存在的标签'],
        }),
      /25 个主题标签/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          preferredTags: ['勇气', '好奇心', '机智', '分享'],
        }),
      /最多选 3 个/,
    )
  })

  it('拒绝未知键', () => {
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          extra: true,
        }),
      /未知键：extra/,
    )
  })
})

describe('story:generate 主角类型校验（v1.1 票 17）', () => {
  it('随机惊喜接受 any/human/animal 并透传', () => {
    for (const protagonistType of ['any', 'human', 'animal'] as const) {
      expect(
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          protagonistType,
        }),
      ).toEqual({ ageBand: '6-7', mode: 'surprise', regenerate: false, protagonistType })
    }
  })

  it('缺省不携带 protagonistType（服务端默认 any）', () => {
    expect(validateInvokePayload('story:generate', { ageBand: '6-7', mode: 'surprise' })).toEqual({
      ageBand: '6-7',
      mode: 'surprise',
      regenerate: false,
    })
  })

  it('拒绝非法主角类型，错误列出三值', () => {
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          protagonistType: 'robot',
        }),
      /主角类型只能是 any、human 或 animal/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'surprise',
          protagonistType: 3,
        }),
      /主角类型只能是 any、human 或 animal/,
    )
  })

  it('灵感模式忽略合法主角类型，但仍拒绝非法值', () => {
    expect(
      validateInvokePayload('story:generate', {
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        protagonistType: 'human',
      }),
    ).toEqual({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
      regenerate: false,
    })

    expectInvalidInput(
      () =>
        validateInvokePayload('story:generate', {
          ageBand: '6-7',
          mode: 'inspiration',
          inspiration: '一条红围巾',
          protagonistType: 'dragon',
        }),
      /主角类型只能是 any、human 或 animal/,
    )
  })
})

describe('书库读取入参校验', () => {
  it('story:list 接受空查询与 tag 筛选', () => {
    expect(validateInvokePayload('story:list', undefined)).toEqual({})
    expect(validateInvokePayload('story:list', {})).toEqual({})
    expect(validateInvokePayload('story:list', { tag: '勇气' })).toEqual({ tag: '勇气' })
  })

  it('story:list 拒绝空白 tag、非字符串 tag 与未知键', () => {
    expectInvalidInput(() => validateInvokePayload('story:list', { tag: '  ' }), /tag/)
    expectInvalidInput(() => validateInvokePayload('story:list', { tag: 1 }), /tag/)
    expectInvalidInput(() => validateInvokePayload('story:list', { mainTag: '勇气' }), /未知键/)
  })

  it('story:load 要求非空 storyId', () => {
    expect(validateInvokePayload('story:load', { storyId: 's-1' })).toEqual({ storyId: 's-1' })
    expectInvalidInput(() => validateInvokePayload('story:load', {}), /storyId/)
    expectInvalidInput(() => validateInvokePayload('story:load', { storyId: ' ' }), /storyId/)
  })

  it('story:delete 要求非空 storyId 并 trim', () => {
    expect(validateInvokePayload('story:delete', { storyId: ' s-1 ' })).toEqual({ storyId: 's-1' })
    expectInvalidInput(() => validateInvokePayload('story:delete', undefined), /对象/)
    expectInvalidInput(() => validateInvokePayload('story:delete', {}), /storyId/)
    expectInvalidInput(() => validateInvokePayload('story:delete', { storyId: '' }), /storyId/)
    expectInvalidInput(() => validateInvokePayload('story:delete', { storyId: 7 }), /storyId/)
    expectInvalidInput(
      () => validateInvokePayload('story:delete', { storyId: 's-1', force: true }),
      /未知键：force/,
    )
  })

  it('story:build-print-document 要求 storyId 与布尔 includePinyin', () => {
    expect(
      validateInvokePayload('story:build-print-document', {
        storyId: 's-1',
        includePinyin: true,
      }),
    ).toEqual({ storyId: 's-1', includePinyin: true })
    expectInvalidInput(
      () => validateInvokePayload('story:build-print-document', { storyId: 's-1' }),
      /includePinyin/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:build-print-document', {
          storyId: 's-1',
          includePinyin: 'yes',
        }),
      /includePinyin/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:build-print-document', {
          storyId: '',
          includePinyin: false,
        }),
      /storyId/,
    )
    expectInvalidInput(
      () =>
        validateInvokePayload('story:build-print-document', {
          storyId: 's-1',
          includePinyin: false,
          extra: 1,
        }),
      /未知键：extra/,
    )
  })
})

describe('settings:update 入参校验', () => {
  it('接受完整补丁（密钥 string 或 null）并原样返回', () => {
    const patch = {
      text: { baseUrl: 'https://api.example.com/v1', model: 'qwen', apiKey: 'sk-1234' },
      image: { apiKey: null },
      reader: { fontSize: 'l', nightMode: true, pinyinVisible: false },
    }
    expect(validateInvokePayload('settings:update', patch)).toEqual(patch)
  })

  it('接受空补丁', () => {
    expect(validateInvokePayload('settings:update', {})).toEqual({})
  })

  it('拒绝根节点与分节未知键', () => {
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { extra: true }),
      /未知键：extra/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { text: { proxy: 'x' } }),
      /未知键：proxy/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { reader: { theme: 'dark' } }),
      /未知键：theme/,
    )
  })

  it('拒绝错误的类型、枚举与密钥形态', () => {
    expectInvalidInput(() => validateInvokePayload('settings:update', { text: 'x' }), /text/)
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { text: { baseUrl: 1 } }),
      /Base URL/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { text: { apiKey: 42 } }),
      /密钥/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { text: { apiKey: '   ' } }),
      /密钥/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { image: { apiKey: {} } }),
      /密钥/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { reader: { fontSize: 'xl' } }),
      /字号/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { reader: { nightMode: 'yes' } }),
      /夜间模式/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { reader: { pinyinVisible: 0 } }),
      /拼音/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { studio: { lastAgeBand: '8-9' } }),
      /未知键：studio/,
    )
  })

  it('拒绝超长 Base URL / 模型名 / 密钥', () => {
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { text: { baseUrl: 'a'.repeat(2049) } }),
      /Base URL/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { text: { model: 'm'.repeat(201) } }),
      /模型名/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:update', { image: { apiKey: 'k'.repeat(4097) } }),
      /密钥/,
    )
  })
})

describe('print:run 入参校验', () => {
  it('接受 system 模式，忽略建议文件名', () => {
    expect(validateInvokePayload('print:run', { mode: 'system' })).toEqual({ mode: 'system' })
    expect(
      validateInvokePayload('print:run', { mode: 'system', suggestedFileName: '/tmp/a.pdf' }),
    ).toEqual({ mode: 'system' })
  })

  it('接受 pdf 模式与可选建议文件名', () => {
    expect(validateInvokePayload('print:run', { mode: 'pdf' })).toEqual({ mode: 'pdf' })
    expect(
      validateInvokePayload('print:run', {
        mode: 'pdf',
        suggestedFileName: '  小故事工坊-月亮.pdf  ',
      }),
    ).toEqual({ mode: 'pdf', suggestedFileName: '小故事工坊-月亮.pdf' })
  })

  it('拒绝非法模式、非字符串文件名与未知键', () => {
    expectInvalidInput(() => validateInvokePayload('print:run', { mode: 'paper' }), /mode/)
    expectInvalidInput(
      () => validateInvokePayload('print:run', { mode: 'pdf', suggestedFileName: 42 }),
      /suggestedFileName/,
    )
    expectInvalidInput(
      () => validateInvokePayload('print:run', { mode: 'pdf', outPath: '/tmp/a.pdf' }),
      /未知键：outPath/,
    )
  })
})

describe('settings:test-text / test-image 入参校验', () => {
  it('test-text 接受缺省、空草稿与合法草稿并 trim 留白', () => {
    expect(validateInvokePayload('settings:test-text', undefined)).toEqual({})
    expect(validateInvokePayload('settings:test-text', {})).toEqual({})
    expect(
      validateInvokePayload('settings:test-text', {
        baseUrl: '  https://api.example.com/v1 ',
        model: '   ',
        apiKey: '',
      }),
    ).toEqual({ baseUrl: 'https://api.example.com/v1' })
  })

  it('test-text 拒绝非字符串、超长值与未知键', () => {
    expectInvalidInput(
      () => validateInvokePayload('settings:test-text', { baseUrl: 1 }),
      /Base URL/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:test-text', { model: 'm'.repeat(201) }),
      /模型名/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:test-text', { apiKey: 'k'.repeat(4097) }),
      /密钥/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:test-text', { temperature: 0.5 }),
      /未知键：temperature/,
    )
  })

  it('test-image 必须确认花费', () => {
    expect(validateInvokePayload('settings:test-image', { acknowledgeCost: true })).toEqual({
      acknowledgeCost: true,
    })
    expectInvalidInput(() => validateInvokePayload('settings:test-image', {}), /确认花费/)
    expectInvalidInput(
      () => validateInvokePayload('settings:test-image', { acknowledgeCost: false }),
      /确认花费/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:test-image', { acknowledgeCost: 'true' }),
      /确认花费/,
    )
  })

  it('test-image 接受可选密钥并拒绝未知键与非法密钥', () => {
    expect(
      validateInvokePayload('settings:test-image', {
        acknowledgeCost: true,
        apiKey: '  sk-test  ',
      }),
    ).toEqual({ acknowledgeCost: true, apiKey: 'sk-test' })
    expect(
      validateInvokePayload('settings:test-image', { acknowledgeCost: true, apiKey: '  ' }),
    ).toEqual({ acknowledgeCost: true })
    expectInvalidInput(
      () => validateInvokePayload('settings:test-image', { acknowledgeCost: true, apiKey: 42 }),
      /密钥/,
    )
    expectInvalidInput(
      () => validateInvokePayload('settings:test-image', { acknowledgeCost: true, model: 'x' }),
      /未知键：model/,
    )
  })
})

describe('无入参通道校验', () => {
  it('story:get-active-generation 无入参', () => {
    expect(validateInvokePayload('story:get-active-generation', undefined)).toBeUndefined()
    expectInvalidInput(() => validateInvokePayload('story:get-active-generation', {}), /不接受入参/)
    expectInvalidInput(
      () => validateInvokePayload('story:get-active-generation', { generationId: 'g' }),
      /不接受入参/,
    )
  })

  it('library:export / library:import / settings:get 接受无载荷', () => {
    expect(validateInvokePayload('library:export', undefined)).toBeUndefined()
    expect(validateInvokePayload('library:import', undefined)).toBeUndefined()
    expect(validateInvokePayload('settings:get', undefined)).toBeUndefined()
  })

  it('拒绝渲染层试图传入路径或任意字段', () => {
    for (const channel of ['library:export', 'library:import', 'settings:get'] as const) {
      expectInvalidInput(
        () => validateInvokePayload(channel, { path: '/tmp/storiette.zip' }),
        /不接受入参/,
      )
      expectInvalidInput(() => validateInvokePayload(channel, {}), /不接受入参/)
      expectInvalidInput(() => validateInvokePayload(channel, '/tmp/x.zip'), /不接受入参/)
    }
  })
})

describe('generationId 类入参校验', () => {
  it('retry-generation / cancel-generation 接受非空 generationId', () => {
    expect(validateInvokePayload('story:retry-generation', { generationId: 'g-1' })).toEqual({
      generationId: 'g-1',
    })
    expect(validateInvokePayload('story:cancel-generation', { generationId: 'g-2' })).toEqual({
      generationId: 'g-2',
    })
  })

  it('retry-generation / cancel-generation 拒绝空白或缺失的 generationId', () => {
    for (const channel of ['story:retry-generation', 'story:cancel-generation'] as const) {
      expectInvalidInput(() => validateInvokePayload(channel, {}), /generationId/)
      expectInvalidInput(
        () => validateInvokePayload(channel, { generationId: '  ' }),
        /generationId/,
      )
      expectInvalidInput(() => validateInvokePayload(channel, { generationId: 1 }), /generationId/)
      expectInvalidInput(
        () => validateInvokePayload(channel, { generationId: 'g', path: '/tmp' }),
        /未知键：path/,
      )
    }
  })

  it('retry-illustration / skip-illustration 接受 generationId + 非负整数 sceneIndex', () => {
    expect(
      validateInvokePayload('story:retry-illustration', { generationId: 'g-1', sceneIndex: 0 }),
    ).toEqual({ generationId: 'g-1', sceneIndex: 0 })
    expect(
      validateInvokePayload('story:skip-illustration', { generationId: 'g-1', sceneIndex: 3 }),
    ).toEqual({ generationId: 'g-1', sceneIndex: 3 })
  })

  it('retry-illustration / skip-illustration 拒绝负数、小数与非数字 sceneIndex', () => {
    for (const channel of ['story:retry-illustration', 'story:skip-illustration'] as const) {
      expectInvalidInput(
        () => validateInvokePayload(channel, { generationId: 'g', sceneIndex: -1 }),
        /sceneIndex/,
      )
      expectInvalidInput(
        () => validateInvokePayload(channel, { generationId: 'g', sceneIndex: 1.5 }),
        /sceneIndex/,
      )
      expectInvalidInput(
        () => validateInvokePayload(channel, { generationId: 'g', sceneIndex: '0' }),
        /sceneIndex/,
      )
      expectInvalidInput(() => validateInvokePayload(channel, { generationId: 'g' }), /sceneIndex/)
      expectInvalidInput(
        () => validateInvokePayload(channel, { generationId: 'g', sceneIndex: 0, extra: 1 }),
        /未知键：extra/,
      )
    }
  })
})
