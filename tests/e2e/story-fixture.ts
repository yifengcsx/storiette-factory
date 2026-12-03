/**
 * E2E 故事夹具（31 号票）。
 *
 * 正文复用 07 号样张的 381 字样文（9 段，含「雪」「灯笼」「屋顶」等可断言
 * 音节），补齐 14 号硬校验的全部字段：2 个场景、`after_paragraph` 严格递增、
 * 四维自检 ≥4 且 `resemblance` 为「无」、主辅标签取自 25 标签库。
 *
 * 随机惊喜的种子主标签由模型自由选择，stub 从用户消息里提取后回填到夹具，
 * 辅标签自动避开主标签，保证每次生成的 JSON 都能通过硬校验。
 *
 * `tests/e2e/story-fixture.test.ts` 用真实 `validateStory` 锁定夹具合法性。
 */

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
    paragraphs: [...SAMPLE_PARAGRAPHS],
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
  const match = /^-\s*主标签：(.+)$/m.exec(userMessage)
  return match === null ? null : (match[1] ?? '').trim()
}
