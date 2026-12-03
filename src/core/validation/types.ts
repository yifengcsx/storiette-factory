/**
 * 故事硬校验的公共类型。
 *
 * `RawStoryOutput` 与 spec §4.2 的输出 JSON 契约逐字段一致（snake_case 保留，
 * 不做对象映射）；诊断供 23 号票转成重写反馈，`code` 使用稳定英文常量。
 */

/** 一条硬校验诊断。校验产出的诊断始终带 `code` 与 `path`；两者可省略以兼容 13 号票的渲染入口。 */
export interface ValidationIssue {
  readonly code?: string
  readonly path?: string
  readonly message: string
  readonly detail?: string | number
}

/** 软提示：只记录、不重写，因此不参与 `ok` 判定。 */
export interface SoftWarning extends ValidationIssue {
  readonly code: string
  readonly path: string
}

export type ValidationResult =
  | { readonly ok: true; readonly warnings: readonly SoftWarning[] }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] }

/** spec §4.2 的插图规划项。 */
export interface RawStoryScene {
  after_paragraph: number
  description: string
}

/** spec §4.2 的四维自检分数键保持 snake_case。 */
export interface RawStorySelfCheckScores {
  age_fit: number
  aftertaste: number
  childlike_language: number
  structure: number
}

export interface RawStorySelfCheck {
  scores: RawStorySelfCheckScores
  weakest: string
  resemblance: string
  adaptation_note: string
}

/** spec §4.2：模型单次返回的单个 JSON 对象。 */
export interface RawStoryOutput {
  title: string
  one_liner: string
  paragraphs: string[]
  visual_anchor: string
  main_tag: string
  sub_tags: string[]
  ending_form: string
  scenes: RawStoryScene[]
  self_check: RawStorySelfCheck
}
