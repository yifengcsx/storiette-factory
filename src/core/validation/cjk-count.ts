/**
 * CJK 汉字计数（spec §4.2、§4.3 第 3 条；14 号票决定 1）。
 *
 * 使用 Unicode `Script=Han` 与 `u` 标志按码点计数；标点、空格、数字、
 * 拉丁字母与非汉字的 emoji 都不计。书架 `word_count` 与本函数同口径。
 */
const HAN_PATTERN = /\p{Script=Han}/gu

export function countCjkHan(text: string): number {
  return text.match(HAN_PATTERN)?.length ?? 0
}
