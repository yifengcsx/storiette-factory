# 13 提示词体系与用户消息模板

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11
Spec: [spec.md](../spec.md) §4.1、§4.2、§4.4、§4.8
Phase: P1 纯函数

## 目标

把 [06 提示词设计终稿](../design/06-story-prompt-system.md) 的创作宪法与五种用户消息模板落成 `core` 静态常量和纯函数。提示词是唯一文本来源，**逐字采用，不改写、不删减**。

## 范围

**做**

- `src/core/prompt/`：
  - `system-prompt.ts`：系统提示词全文常量，含 `PROMPT_VERSION = '1'`。
  - `templates.ts`：五种用户消息模板的渲染函数。
  - `avoid-list.ts`：把最近 5 篇故事的投影格式化为避免清单文本。
  - `retry.ts`：失败重试时在用户消息后追加诊断；JSON 解析失败时附原始输出前 500 字。
- 系统提示词必须逐字包含 06 §2 的全部内容：
  - 12 条适龄红线全文；
  - 15 条创作检查表全文；
  - 25 个主题标签的定义、五母题簇、三组近义消歧；
  - 两个年龄带的字数/句长/结构/幽默参数；
  - 六拍结构、八种结局形态；
  - JSON 输出契约与四维自检要求。
- 用户消息模板（06 §3）：
  1. 随机惊喜；
  2. 灵感；
  3. 换一篇（随机惊喜）；
  4. 换一篇（同一灵感）；
  5. 失败重试（原消息 + 诊断）。
- 渲染函数输入输出明确，避免调用方拼字符串：

```ts
interface RenderUserMessageInput {
  mode: 'surprise' | 'inspiration'
  inspiration?: string          // 已 trim，1–100 字；由 14/23 保证
  regenerate?: boolean
  seed?: Seed                   // surprise 模式
  avoidList?: AvoidListEntry[]  // 最多 5 条
  diagnosis?: ValidationIssue[] // 失败重试
  rawOutputExcerpt?: string     // 仅 JSON 解析失败重试，≤500 字
}

function renderUserMessage(input: RenderUserMessageInput): string
```

- 避免清单只取 `title`、`one_liner`、`main_tag`、`ending_form`，最多 5 条；不包含正文、图片或诊断。
- 测试断言提示词不含 06 明确禁止的内容：标签的「典型冲突设定」示例不得进入提示词。

**不做**

- 不实现 AI 调用、JSON 解析、硬校验、种子采样、避免清单查询（分别在 14、15、19、23）。
- 不发送 `response_format` / `seed` / `temperature` / `max_tokens` / `stream`（19 号票的请求体约束）。
- 不在票里复制提示词全文（06 是唯一来源，避免双源漂移）。

## 本票决定（推荐方案）

1. **逐字搬运**：实现时从 06 §2 复制，不允许「按记忆重写」；用测试做结构核对（DT15）。
2. **函数式模板**：模板不依赖 Electron/Node；只做字符串渲染，便于 fake 测试。
3. **诊断格式**：`ValidationIssue` 由 14 号票定义；本票只负责把诊断列表渲染成可读文本（规则 + 位置 + 说明）。
4. **无状态**：不缓存、不读写文件；`PROMPT_VERSION` 常量随代码版本管理。

## 实施要点

- 06 §2 的系统提示词可能很长；用模板字符串或分段常量拼接，但最终输出必须与原文一致。拼接不得改变标点、空行或顺序。
- 五种模板的边界：
  - `mode=surprise` 且 `regenerate=false`：随机惊喜模板，必须含种子四项；
  - `mode=inspiration` 且 `regenerate=false`：灵感模板，必须含灵感原文；
  - `regenerate=true` 且 `mode=surprise`：换一篇（随机惊喜），重新抽种子，附避免清单；
  - `regenerate=true` 且 `mode=inspiration`：换一篇（同一灵感），保留灵感，附避免清单与「至少更换两项」约束；
  - 失败重试：原用户消息 + 诊断；若 JSON 解析失败，再附原始输出前 500 字。
- 避免清单为空时：不输出「避免清单：」空段落，避免提示词噪音。
- 诊断文本不得包含密钥、请求头或完整请求体。

## 验收标准

- [ ] `systemPrompt` 含 12 条红线、15 条检查表、25 个标签定义、三组消歧、八种结局、四维自检、JSON 字段；逐项测试通过。
- [ ] `systemPrompt` 不含 25 个标签的「典型冲突设定」示例文本；测试用至少 3 个已知示例串做否定断言，并配阳性对照（确认原文其他部分能命中）。
- [ ] 五种模板都能渲染，且各自包含必要字段：种子四项 / 灵感原文 / 避免清单 / 重试诊断。
- [ ] 避免清单最多 5 条；超过 5 条时只取前 5 条（由调用方按时间排序，本票不排序）。
- [ ] 灵感模式不渲染种子；随机惊喜模式不渲染灵感。
- [ ] JSON 解析失败重试时附原始输出前 500 字；正常校验失败不附原始输出。
- [ ] 渲染结果不含密钥、`Authorization`、图片 URL。
- [ ] `PROMPT_VERSION === '1'`；常量只读。

## 测试映射

- spec 覆盖 A 的提示词部分：12 红线、25 标签与消歧、八结局、四维自检、JSON 字段、五种模板、避免清单 ≤5、灵感 ≤100。
- 06 §5 验收清单中与本票相关的条目。

## 工件引用

- [06 提示词设计终稿](../design/06-story-prompt-system.md) §2（系统提示词全文）、§3（五种模板）、§5（验收清单）
- [spec.md](../spec.md) §4.1、§4.2、§4.8

## 风险

- 逐字搬运容易漏段；建议实现后按 06 §2 的小节顺序做一次人工 diff，再跑结构测试。
- 06 与 spec 若有措辞冲突，以 spec 为准并记录；不得静默改 06 原文。

## Comments

- Date: 2026-12-03
- Merge: `1da06cc`
- 验证：与 `design/06-story-prompt-system.md` §2 逐字 diff 0 差异（152 行 / 12 小节）；结构测试 20 条；五种模板与避免清单 ≤5 均覆盖。
- 偏差：06 §2 不含五母题簇表，簇归属落在 `src/core/rules/tags.ts`（14/15 复用）；「典型冲突设定」否定断言的阳性对照实际锚定 `research/01-classics-methodology.md`（票面写「06 原文」与事实不符）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
