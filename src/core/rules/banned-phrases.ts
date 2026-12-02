/**
 * 禁用句式与中文引号内对话剥离（spec §4.3 第 7 条、06 §2【五、结尾与回味点】）。
 *
 * 前三条叙事句式先剥离中文引号内的对话再匹配；「小朋友们要」全文匹配，
 * 即使出现在对话内也算失败。
 */
export const BANNED_NARRATIVE_PHRASES = Object.freeze([
  '这个故事告诉我们',
  '这个故事教会我们',
  '我们应该',
] as const)

export const BANNED_UNCONDITIONAL_PHRASES = Object.freeze(['小朋友们要'] as const)

/** 成对的四类中文引号；未成对时保持原样，避免误删叙事。 */
const QUOTED_DIALOGUE_PATTERNS = [
  /「[^」]*」/gu,
  /『[^』]*』/gu,
  /“[^”]*”/gu,
  /‘[^’]*’/gu,
] as const

/** 去掉中文引号内的整段对话（含引号），只留引号外文本。 */
export function stripQuotedDialogue(text: string): string {
  return QUOTED_DIALOGUE_PATTERNS.reduce(
    (current, pattern) => current.replace(pattern, ''),
    text,
  )
}