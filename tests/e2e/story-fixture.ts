/**
 * E2E 故事夹具（31 号票；v1.1 票 15 扩展）。
 *
 * 正文复用 07 号样张的 381 字样文（9 段，含「雪」「灯笼」「屋顶」等可断言
 * 音节），补齐 14 号硬校验的全部字段：2 个场景、`after_paragraph` 严格递增、
 * 四维自检 ≥4 且 `resemblance` 为「无」、主辅标签取自 25 标签库。
 *
 * 10–12 带用加长的 11 段夹具，满足 500–900 CJK 字硬边界；stub 从用户消息
 * 读出年龄带后选择对应长度。随机惊喜的种子主标签由模型自由选择，stub 从
 * 用户消息里提取后回填到夹具，辅标签自动避开主标签，保证每次生成的 JSON
 * 都能通过硬校验。
 *
 * `tests/e2e/story-fixture.test.ts` 用真实 `validateStory` 锁定夹具合法性。
 */

import type { AgeBand } from '../../src/core/contracts/types'

export interface StorySceneJson {
  after_paragraph: number
  description: string
}

export interface StoryJson {
  title: string
  one_liner: string
  paragraphs: string[]
  visual_anchor: string
  main_tag: string
  sub_tags: string[]
  ending_form: string
  scenes: StorySceneJson[]
  self_check: {
    scores: {
      age_fit: number
      aftertaste: number
      childlike_language: number
      structure: number
    }
    weakest: string
    resemblance: string
    adaptation_note: string
  }
}

/** 07 号样张正文（9 段）；CJK 汉字计数 381，落在 300–800 硬边界内。 */
export const SAMPLE_PARAGRAPHS: readonly string[] = [
  '雪停了，森林里静得能听见月光落在树枝上的声音。',
  '小狐狸阿橙围着红围巾，在门口捡到一盏暖黄的小灯笼。灯笼下压着一张纸条：请送到屋顶上。纸条上的字歪歪扭扭，像被风吹过。',
  '“屋顶？”阿橙抬头，只看见黑黑的树影。他摸了摸围巾，把灯笼举高，灯芯轻轻跳了一下。',
  '他沿着小河走，雪地发出“咯吱咯吱”的响声。风把围巾吹得飘起来，灯笼却一直亮着。',
  '走到小镇边，阿橙遇见一只小刺猬。小刺猬缩成一团说：“屋顶那么高，你上不去的。”说完，它缩成一个圆圆的小球。',
  '阿橙没有回头。他找到一架靠在墙边的旧梯子，一级一级往上爬。梯子“吱呀”响，他把灯笼咬在嘴里，两只爪子抓紧横木。爬到一半，梯子晃了一下，阿橙屏住呼吸，把灯笼抱得更紧。',
  '屋顶上，小兔子正等着。她背着邮包，身边摊着许多没有送出的信。',
  '“这是你的灯笼吗？”阿橙问。小兔子摇摇头，笑了：“不是我的，是给每一个怕黑的人的。”她把一封信放进阿橙的口袋：“这一封，送给你。”',
  '月亮升起来，灯笼的光顺着屋顶，照到一条回家的小路上。阿橙把围巾分了一半给小兔子，两个人并排坐着，看雪一点一点亮起来。',
]

export const EXPECTED_WORD_COUNT = 381

/**
 * 10–12 带加长夹具：在 07 号样张后接着写两段，CJK 字数落在 500–900 硬边界内。
 * 第 1 段承接「屋顶上的灯笼」，第 2 段收束，保持与前 9 段一致的世界观。
 */
export const LONG_EXTRA_PARAGRAPHS: readonly string[] = [
  '第二天，阿橙又走过那条小河。雪水叮咚响，屋顶上的灯笼还亮着，像一颗不肯睡的小星星。他想起纸条上歪歪扭扭的字，忽然明白，那盏灯不是要他送上去，而是要他把光送到每一个怕黑的地方。',
  '小兔子从屋顶探出头，把邮包举得高高的：“今天的信，还是送给你。”阿橙接过信，里面只有一句话：谢谢你没有回头。他把围巾分给更多路过的小动物，雪地里亮起一盏又一盏小灯笼。',
]

export const LONG_PARAGRAPHS: readonly string[] = [
  ...SAMPLE_PARAGRAPHS,
  ...LONG_EXTRA_PARAGRAPHS,
]

/** 381 + 78 + 72 = 531（手算汉字，落在 10–12 的 500–900 硬边界内）。 */
export const EXPECTED_LONG_WORD_COUNT = 531

/** PDF 断言用的已知音节：第 1 段「雪」的带调拼音。 */
export const EXPECTED_PINYIN_SYLLABLE = 'xuě'

export const ORIGINAL_TITLE = '屋顶上的灯笼'
export const REGENERATED_TITLE = '雪夜的邮差'
export const ORIGINAL_ONE_LINER = '小狐狸把一盏亮着的灯笼送上了屋顶。'
export const REGENERATED_ONE_LINER = '雪夜的小镇里，一封没有地址的信找到了收信人。'

const ORIGINAL_SCENES: readonly StorySceneJson[] = [
  { after_paragraph: 4, description: '小狐狸阿橙在雪地里举起暖黄的小灯笼' },
  { after_paragraph: 7, description: '小兔子背着邮包，在屋顶上等信' },
]

/** 32 号票：跳过规则需要 3 张以上插图（有未决场景时才能跳过）。 */
const THIRD_SCENE: StorySceneJson = {
  after_paragraph: 9,
  description: '小兔子把信递给阿橙，围巾在雪夜里轻轻飘动',
}

export const SCENE_DESCRIPTIONS = {
  first: ORIGINAL_SCENES[0]?.description ?? '',
  second: ORIGINAL_SCENES[1]?.description ?? '',
  third: THIRD_SCENE.description,
} as const

/** 图像 stub 的失败/挂起规则按场景描述片段匹配。 */
export const SCENE_MARKERS = {
  first: '举起暖黄的小灯笼',
  second: '在屋顶上等信',
  third: '把信递给阿橙',
} as const

export function sceneDescriptions(count: 2 | 3): string[] {
  const base = [SCENE_DESCRIPTIONS.first, SCENE_DESCRIPTIONS.second]
  return count === 3 ? [...base, SCENE_DESCRIPTIONS.third] : base
}

/** 辅标签备选池；stub 取前两个与主标签不重复的，满足 1–3 个且不重复。 */
const SUB_TAG_POOL: readonly string[] = ['怕与安全感', '友谊', '善良', '分享', '坚持', '成长']

export type StoryVariant = 'original' | 'regenerate'

export interface BuildStoryOptions {
  /** 随机惊喜的种子主标签；必须来自 25 标签库。 */
  mainTag: string
  variant?: StoryVariant
  /** 插图数量；默认 2，32 号票的跳过路径用 3。 */
  sceneCount?: 2 | 3
  /** 年龄带；10–12 用加长夹具，其余用 381 字样张。默认 6–7。 */
  ageBand?: AgeBand
}

export function pickSubTags(mainTag: string): string[] {
  const picked = SUB_TAG_POOL.filter((tag) => tag !== mainTag).slice(0, 2)
  return [...picked]
}

/** 生成一份可通过 14 号硬校验的故事 JSON。 */
export function buildStory(options: BuildStoryOptions): StoryJson {
  const variant = options.variant ?? 'original'
  const regenerated = variant === 'regenerate'
  const scenes =
    options.sceneCount === 3
      ? [...ORIGINAL_SCENES, THIRD_SCENE].map((scene) => ({ ...scene }))
      : ORIGINAL_SCENES.map((scene) => ({ ...scene }))

  return {
    title: regenerated ? REGENERATED_TITLE : ORIGINAL_TITLE,
    one_liner: regenerated ? REGENERATED_ONE_LINER : ORIGINAL_ONE_LINER,
    paragraphs: [...(options.ageBand === '10-12' ? LONG_PARAGRAPHS : SAMPLE_PARAGRAPHS)],
    visual_anchor: regenerated
      ? '雪夜小镇的木屋顶，一盏暖黄的小灯笼照着邮包与信件'
      : '毛茸茸的小狐狸阿橙围着红围巾，提一盏暖黄的小灯笼，雪夜森林',
    main_tag: options.mainTag,
    sub_tags: pickSubTags(options.mainTag),
    ending_form: regenerated ? '转化式' : '回归式',
    scenes,
    self_check: {
      scores: {
        age_fit: 5,
        aftertaste: 4,
        childlike_language: 5,
        structure: 5,
      },
      weakest: '回味点还可以再轻一点',
      resemblance: '无',
      adaptation_note: '原创故事，未改编任何既有作品。',
    },
  }
}

/** 从随机惊喜用户消息里读出创作种子的主标签（`- 主标签：勇气`）。 */
export function seedMainTagFromUserMessage(userMessage: string): string | null {
  return parseSeedFromUserMessage(userMessage)?.mainTag ?? null
}

const AGE_BAND_BY_LABEL: Readonly<Record<string, AgeBand>> = {
  '6–7 岁': '6-7',
  '8–9 岁': '8-9',
  '10–12 岁': '10-12',
  '8–10 岁': '8-10',
}

/** 从用户消息首行读出年龄带（`年龄带：8–9 岁`），未识别返回 null。 */
export function ageBandFromUserMessage(userMessage: string): AgeBand | null {
  const match = /^年龄带：(.+)$/m.exec(userMessage)
  return match === null ? null : (AGE_BAND_BY_LABEL[(match[1] ?? '').trim()] ?? null)
}

export interface ParsedCreativeSeed {
  mainTag: string
  character: string
  scene: string
  object: string
}

/** 从随机惊喜用户消息里读出四项种子；任一项缺失返回 null。 */
export function parseSeedFromUserMessage(userMessage: string): ParsedCreativeSeed | null {
  const read = (label: string): string | null => {
    const match = new RegExp(`^-\\s*${label}：(.+)$`, 'm').exec(userMessage)
    return match === null ? null : (match[1] ?? '').trim()
  }
  const mainTag = read('主标签')
  const character = read('角色')
  const scene = read('场景')
  const object = read('物件')
  if (mainTag === null || character === null || scene === null || object === null) {
    return null
  }
  return { mainTag, character, scene, object }
}
