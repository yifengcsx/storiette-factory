/**
 * 拼音注音器契约（spec §9）。逐字 `<ruby>` 的数据源：
 * `PinyinWord` 由渲染层包成 `<span class="word">`，`PinyinChar` 一一对应 `<ruby>`。
 *
 * `pinyin: null` 表示该字符不可注音（生僻字、标点、数字、英文等）；
 * 不使用空字符串，避免渲染层把「无拼音」与「拼音为空」混为一谈。
 */

export interface PinyinChar {
  char: string
  pinyin: string | null
}

export interface PinyinWord {
  text: string
  chars: PinyinChar[]
}

export interface PinyinAnnotator {
  annotate(paragraph: string): PinyinWord[]
}
