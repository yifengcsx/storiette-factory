import type { PrintDocument } from '../../src/core/contracts/types'

/**
 * 打印视图探针的 fixture：覆盖题头、7 段正文、2 张满宽插图与「— 完 —」，
 * 足以自然分页到 ≥2 页。第一段包含已知拼音音节（雪/停/声），供 PDF 文本断言。
 * 插图使用自包含 4:3 PNG data URI，探针零外部请求。
 */
export const PROBE_TITLE = '屋顶上的灯笼'

const ILLUSTRATION_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAGUlEQVR4nGO4o6EBRwwaCwLgiEHD7QQcAQANCg3pBr9QDAAAAABJRU5ErkJggg=='

const PARAGRAPH_ONE = [
  '雪停了，森林里静得能听见月光落在树枝上的声音。小狐狸阿橙围着红围巾，在门口捡到一盏暖黄的小灯笼。',
  '灯笼的纸面上画着一座屋顶，屋顶上有一盏小小的灯。阿橙把灯笼举高，灯芯轻轻跳了一下，雪地发出咯吱咯吱的响声。',
  '风把围巾吹得飘起来，灯笼却一直亮着。他沿着小河往前走，河面结了一层薄冰，冰下还有水在慢慢流动。',
  '远处的屋顶像一排安静的小山，烟囱里冒出细细的白烟。阿橙想，纸条上写着送到屋顶上，那就一定有人在等这盏灯。',
].join('')

const PARAGRAPH_TWO = [
  '镇子边上的老墙有一道裂缝，裂缝里长着一小丛青苔。阿橙把灯笼凑近，看见青苔上结着细小的霜花，像谁撒下的一把碎星星。',
  '他伸手碰了碰，霜花没有化，反倒亮了一下。墙后传来轻轻的咳嗽声，一只小刺猬缩成圆球，只露出两只黑亮的眼睛。',
  '小刺猬说，夜里太黑，它不敢回家。阿橙把灯笼放低，让光落在刺猬的脚边。他们一起走过石桥，桥下的水把灯光揉成一条一条的金线。',
  '小刺猬走在前面，走几步就回头看一眼，好像怕灯光忽然不见。阿橙说，别怕，灯芯是我奶奶做的，能亮一整夜。',
].join('')

const PARAGRAPH_THREE = [
  '到了梯子下面，小刺猬停下脚步。它说，梯子太高，它的刺会挂住横木。阿橙想了想，把围巾解下来，围在刺猬的脖子上，又把它放进自己的口袋里。',
  '口袋不大，刺猬刚好露出半个脑袋。阿橙一手提灯笼，一手扶着梯子，慢慢地往上爬。梯子吱呀吱呀地响，每响一声，刺猬就数一声。',
  '数到二十的时候，他们到了屋顶。屋顶上，小兔子背着邮包，正坐在烟囱旁边等他们。她把一叠信放在膝盖上，信纸被风吹得轻轻翻动。',
].join('')

const PARAGRAPH_FOUR = [
  '小兔子说，这些信都是写给怕黑的人的，可是她一个人送不完。阿橙把灯笼挂到屋顶的钩子上，暖暖的光一下子铺开，照见瓦片上的霜，也照见远处一条回家的小路。',
  '小刺猬从口袋里探出头，第一次看见这么高的地方。小兔子把一封信念给他们听。信上说，我家的窗户朝北，夜里看不见月亮，我有点害怕。',
  '小兔子说，这封信要送到山脚下的木屋，可是下山的路要走过一片松林。阿橙说，我们一起去。他把灯笼从钩子上取下来，光跟着他走。',
].join('')

const PARAGRAPH_FIVE = [
  '松林里很静，只有雪从枝头落下的声音。小刺猬坐在口袋里，听见远处有滴答滴答的响动，原来是冰凌在滴水。',
  '阿橙把灯笼举到树枝下面，冰凌被照得透明，像一串小铃铛。小兔子说，等到春天，这些冰凌都会变成水，流进小河，再流到镇子外面去。',
  '阿橙说，那时候我们再来看，看看春天把灯笼照过的地方变成了什么样子。山脚下的木屋亮着一盏很小的灯，他们把信从门缝里塞进去。',
].join('')

const PARAGRAPH_SIX = [
  '屋里传来轻轻的脚步声。门开了一条缝，一位老爷爷接过信，读着读着就笑了。他说，谢谢你们，我今晚不怕黑了。',
  '阿橙把灯笼举高，让光照在老爷爷的门口。老爷爷说，这盏灯真暖。阿橙说，灯是奶奶做的，光是我们一起送来的。回家的路上，雪停了。',
].join('')

const PARAGRAPH_SEVEN = [
  '月亮从云后面出来，把屋顶照得亮亮的。小兔子把剩下的信抱在怀里，说，明天还要送。小刺猬从口袋里爬出来，说，明天它也要来。',
  '阿橙把围巾分了一半给小刺猬，三个人并排走着，看雪一点一点亮起来。屋顶上的灯笼还挂在那里，风一吹，它就轻轻摇一摇，好像在说，晚安，晚安。',
].join('')

export const PROBE_DOCUMENT: PrintDocument = {
  title: PROBE_TITLE,
  meta: {
    ageBand: '6-7',
    tags: ['勇气', '怕与安全感'],
    wordCount: 381,
    createdAt: '2026-12-02T04:00:00.000Z',
  },
  includePinyin: true,
  blocks: [
    { kind: 'paragraph', paragraphIndex: 0, text: PARAGRAPH_ONE },
    { kind: 'paragraph', paragraphIndex: 1, text: PARAGRAPH_TWO },
    { kind: 'paragraph', paragraphIndex: 2, text: PARAGRAPH_THREE },
    {
      kind: 'illustration',
      sceneIndex: 0,
      afterParagraph: 3,
      url: ILLUSTRATION_DATA_URI,
    },
    { kind: 'paragraph', paragraphIndex: 3, text: PARAGRAPH_FOUR },
    { kind: 'paragraph', paragraphIndex: 4, text: PARAGRAPH_FIVE },
    {
      kind: 'illustration',
      sceneIndex: 1,
      afterParagraph: 5,
      url: ILLUSTRATION_DATA_URI,
    },
    { kind: 'paragraph', paragraphIndex: 5, text: PARAGRAPH_SIX },
    { kind: 'paragraph', paragraphIndex: 6, text: PARAGRAPH_SEVEN },
  ],
}

export const PROBE_IMAGE_COUNT = 2
