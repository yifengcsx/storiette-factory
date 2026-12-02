/**
 * 词组级 `customPinyin` 覆盖词典（spec §9）。
 *
 * 只登记**完整词条**，绝不登记单字全量覆盖：单字「地」读 de 会误伤土地/地方，
 * 单字「得」读 de 会误伤得到/得意。键为词条原文，值为空格分隔的带调拼音；
 * 值中的音节数必须与词条字数一致（多一个/少一个会让 pinyin-pro 返回空拼音）。
 *
 * 本文件只导出数据，不写逻辑；扩充词典无需改注音器。
 */
export const CUSTOM_PINYIN: Readonly<Record<string, string>> = {
  // 「地/得」结构助词（按词义 de / děi / dé）
  慢慢地: 'màn màn de',
  高兴地: 'gāo xìng de',
  静静地: 'jìng jìng de',
  轻轻地: 'qīng qīng de',
  飞快地: 'fēi kuài de',
  大声地: 'dà shēng de',
  小声地: 'xiǎo shēng de',
  认真地: 'rèn zhēn de',
  开心地: 'kāi xīn de',
  伤心地: 'shāng xīn de',
  渐渐地: 'jiàn jiàn de',
  跑得: 'pǎo de',
  说得: 'shuō de',
  笑得: 'xiào de',
  飞得: 'fēi de',
  跳得: 'tiào de',
  唱得: 'chàng de',
  我得回家: 'wǒ děi huí jiā',
  得到了: 'dé dào le',

  // 轻声词
  妈妈: 'mā ma',
  爸爸: 'bà ba',
  爷爷: 'yé ye',
  朋友: 'péng you',
  时候: 'shí hou',
  眼睛: 'yǎn jing',
  葡萄: 'pú tao',
  明白: 'míng bai',
  东西: 'dōng xi',
  衣服: 'yī fu',

  // 名词后缀「子」
  箱子: 'xiāng zi',
  桌子: 'zhuō zi',
  椅子: 'yǐ zi',
  孩子: 'hái zi',
  兔子: 'tù zi',
  种子: 'zhǒng zi',
  儿子: 'ér zi',
  影子: 'yǐng zi',
  房子: 'fáng zi',
  叶子: 'yè zi',
  鞋子: 'xié zi',
  帽子: 'mào zi',
  日子: 'rì zi',
  样子: 'yàng zi',
  院子: 'yuàn zi',
  果子: 'guǒ zi',

  // 名词后缀「头」
  石头: 'shí tou',
  木头: 'mù tou',
  骨头: 'gǔ tou',
  枕头: 'zhěn tou',
  舌头: 'shé tou',
  馒头: 'mán tou',
  前头: 'qián tou',
  后头: 'hòu tou',
  上头: 'shàng tou',
  下头: 'xià tou',
  里头: 'lǐ tou',
  外头: 'wài tou',
  念头: 'niàn tou',
  甜头: 'tián tou',

  // 名词后缀「们」
  我们: 'wǒ men',
  你们: 'nǐ men',
  他们: 'tā men',
  她们: 'tā men',
  它们: 'tā men',
  人们: 'rén men',
  孩子们: 'hái zi men',
  朋友们: 'péng you men',
  同学们: 'tóng xué men',
  老师们: 'lǎo shī men',
  家长们: 'jiā zhǎng men',
  小朋友们: 'xiǎo péng you men',

  // 方位词（后缀轻声）
  早上: 'zǎo shang',
  晚上: 'wǎn shang',
  上面: 'shàng mian',
  下面: 'xià mian',
  里面: 'lǐ mian',
  外面: 'wài mian',
  前面: 'qián mian',
  后面: 'hòu mian',
  家里: 'jiā li',
  屋里: 'wū li',
  心里: 'xīn li',
  村里: 'cūn li',
  地上: 'dì shang',
  天上: 'tiān shang',
  山上: 'shān shang',
  路上: 'lù shang',
  桌上: 'zhuō shang',
  手上: 'shǒu shang',
  身上: 'shēn shang',
  头上: 'tóu shang',

  // 专名多音字
  解缙: 'xiè jìn',
  曾国藩: 'zēng guó fān',
  单于: 'chán yú',
  仇英: 'qiú yīng',
  区健: 'ōu jiàn',

  // 地名多音字
  乐清: 'yuè qīng',
  台州: 'tāi zhōu',
}

/**
 * 非儿化「儿」词表（儿在词尾）：前一个字 + 儿。
 * 儿化的 `X儿` 走注音器规则注 `r`；这些词里的「儿」是独立音节，保持 ér。
 */
export const NON_ERHUA_ER_ENDINGS: ReadonlySet<string> = new Set([
  '女儿',
  '婴儿',
  '孤儿',
  '幼儿',
  '胎儿',
  '少儿',
  '男儿',
  '健儿',
  '患儿',
  '宠儿',
  '托儿',
])

/** 非儿化「儿」词表（儿在词首）：儿 + 后一个字。 */
export const NON_ERHUA_ER_BEGINNINGS: ReadonlySet<string> = new Set([
  '儿子',
  '儿童',
  '儿歌',
  '儿时',
  '儿女',
  '儿戏',
  '儿媳',
  '儿孙',
  '儿科',
  '儿化',
  '儿郎',
  '儿行',
])
