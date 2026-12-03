# 23 生成管线、会话状态机与成品入库

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 13、14、15、17、18、19、20、21、22
Spec: [spec.md](../spec.md) §3、§4、§6.1
Phase: P3 编排

## 目标

实现唯一的应用级 AI 编排接缝 `StoryService`：内存生成会话、事件流、文本质量闸门、一次自动重写、插图并行/重试/跳过、取消与失败恢复、成品入库、列表/加载、打印文档投影、导出/导入委托。**本票是核心大票，建议单 owner 连续完成；其他票不得并行修改 `src/core/story-service/`。**

## 范围

**做**

- `src/core/story-service/`：
  - `story-service.ts`：实现 spec §6.1 的全部方法。
  - `session.ts`：内存会话与状态机。
  - `events.ts`：订阅/退订与事件类型（类型来自 11）。
  - `illustration-runner.ts`：并行场景调度、attempt、retry/skip。
  - `save-story.ts`：成品入库顺序与回滚。
  - `print-document.ts`：`buildPrintDocument` 纯投影。
- 注入依赖（11 号契约）：`TextClient`、`ImageClient`、`StoryRepository`、`SettingsStore`、`IllustrationStore`、`LibraryArchive`、`SecretCipher`、`Clock`、`Logger`。
- 状态机：
  - `generating → validating → (rewriting) → illustrating → done | failed | cancelled`；
  - `rewriting` 是 `validating` 子状态，不新增顶层状态；
  - 文案映射由 renderer 做（28），事件只发 phase。
- 命令与语义：
  - `generate(input)`：无会话才允许；入参校验（年龄带、模式、灵感 trim 1–100）；配置快照（文本 baseUrl/model/key、图像 key）；缺配置 `E_CONFIG_MISSING` + `details.missing`；非法 `E_INVALID_INPUT`；已有会话（含 `failed`）`E_BUSY`；返回 `{ generationId }`，异步跑管线。
  - `retryGeneration(id)`：仅 `failed`；text → 同输入重跑文本；validation → 同输入 + 上次诊断重跑文本；illustration → 保留已验文本与 ready 图，只重跑无图场景。重试沿用会话已抽的种子与避免清单，不重新抽；自动重写仍每次文本尝试至多 1 次。
  - `retryIllustration(id, sceneIndex)`：仅 `illustrating` 且该场景 `failed`；attempt+1；不影响其他场景。
  - `skipIllustration(id, sceneIndex)`：仅 `illustrating` 且该场景连续失败 ≥2；置 skipped；全部已决时按 ready 数结算。最后一张不可跳过是 UI 约束（28），服务端只判 attempt ≥2。
  - `cancelGeneration(id)`：任意非终态（含 `failed`）；中止在途请求、删除临时目录、发 `cancelled`、释放 busy。
- 文本阶段：
  - 用 13 渲染系统/用户消息；19 调用；14 解析与硬校验；
  - 不合格 → 一次自动重写（带诊断）；第二次仍不合格 → `failed(stage='validation')`，`details.issues` 保留最后诊断；
  - 软提示只记日志/会话诊断，不触发重写、不落库、不影响流程；
  - 文本闸门通过前**图像客户端零调用**；
  - 不做 token 流式、不在两次文本调用间发增量事件。
- 插图阶段：
  - `scenes` 2–4；全部并行提交（低于服务端 5 并发）；
  - 逐张状态 `pending/generating/ready/failed/skipped`，事件带 attempt 与可选 message；
  - 单张失败不自动重试；手动 retry/skip；ready ≥1 且全部已决 → done；ready = 0 → `failed(stage='illustration')`；
  - 图片字节通过 18 写临时文件；保存原始字节与 MIME 扩展。
- 成品入库：
  - 先把 ready 临时图移到最终目录，再单事务插入 `stories` + `story_illustrations`；
  - DB 写入失败删除刚移入的目录，整次生成失败（不落库）；
  - 只保存 ready 插图；skipped 不落行；`created_at` 用 Clock 的成品完成时刻；`word_count` 用 14 的 CJK 计数；
  - 保存恰好一次；`done` 事件含 `StorySummary`；详情由 renderer 再 `load`。
- 失败/取消不落库；失败会话保留已验文本/诊断/ready 临时图供重试；应用退出即失（ADR-0001）。
- `list({tag?})` / `load({storyId})`：委托 17；返回 `StorySummary`/`StoryDetail`，URL 用 `storyImageUrl` 纯函数。
- `buildPrintDocument({storyId, includePinyin})`：读详情，按 `afterParagraph` 交错段落/插图；`meta` 含 `createdAt`、ageBand、tags（`[main_tag, ...sub_tags]`）、wordCount；`includePinyin` 回显；标题/标签/字数正确。
- `exportLibrary` / `importLibrary`：委托 22；不绕过存档层。
- 换一篇：
  - `regenerate=true` 时查询最近 5 篇（含刚完成当前篇），组避免清单，走 13 的换一篇模板；
  - 灵感模式保留同一灵感与年龄带；随机惊喜模式重新抽种子；
  - `regenerate=false` 不附避免清单；
  - 避免清单合规性不做本地校验（spec §4.8）。
- 配置快照：会话开始时快照；中途改设置不影响本次。
- 事件：`subscribe(listener)` 返回退订；事件类型与 spec §3.2 一致。
- 测试：fake 全部依赖；覆盖 spec 覆盖 B 与 C 的相关条目；真实 SQLite 的仓储细节在 17。

**不做**

- 不做 IPC handler / preload（26）、不做 UI（28）、不做对话框（26）。
- 不做启动清扫调度（26；函数在 18）。
- 不做打印视图/打印执行（24）；只产出 `PrintDocument`。
- 不做真实网络调用（fake/stub）。
- 不做删除/编辑故事、后台续跑、崩溃恢复（Out of Scope）。

## 本票决定（推荐方案）

1. **会话对象内存持有**：包含 id、输入、配置快照、阶段、已验文本、诊断、场景状态、attempt、临时图引用；不写库（ADR-0001）。
2. **保存顺序**：`promote` 临时图 → 事务插入 → 成功清理会话；DB 失败删最终目录（spec §2.3）。不先写 DB 再移图。
3. **`save` 是内部方法**：不暴露 IPC；只有 `illustrating` 结算为 done 时调用一次。
4. **事件与状态更新顺序**：先更新内存状态，再发事件；`done` 在入库成功后发；`failed`/`cancelled` 在清理后发。订阅者异常不得打断管线（try/catch 记日志）。
5. **文本重试边界**：只有用户手动 `retryGeneration` 才增加文本调用次数；自动重写最多 1 次；`stage=illustration` 的重试不调用文本客户端。
6. **最后一张跳过**：服务端允许 attempt ≥2 的任何场景跳过（包括最后一张）；UI 负责不展示。若跳过导致 ready=0，结算为 failed。
7. **换一篇当前篇**：最近 5 篇查询发生在 `done` 之后的新会话开始，包含刚完成篇；避免清单字段从 `recent(5)` 取。
8. **打印投影**：`buildPrintDocument` 放在本票而不是 24；24 只负责视图/执行。
9. **URL**：`StorySummary.coverUrl` 取最小 `scene_index` 的插图；`StoryDetail.images` 按 `afterParagraph` 升序；URL 由 `storyImageUrl` 生成，不传绝对路径。

## 实施要点

- `generate` 流程建议：
  1. 校验输入与配置（快照）；
  2. 创建 generationId；
  3. 发 state `generating`；
  4. 文本调用 → 解析/校验 → 通过或重写；
  5. 发 state `illustrating`；创建场景槽位并全部并行；
  6. 每张完成/失败发 illustration 事件；
  7. 全部已决 → 结算；成功则保存并 done；失败则 failed。
- 文本配置快照：从 `SettingsStore` 读 `text.baseUrl`、`text.model`、`text.apiKey`，密钥通过 `SecretCipher.read(key, storedValue)` 读取（含 safeStorage 不可用时的内存回退）；任一缺失/不可读 → `E_CONFIG_MISSING`，`details.missing` 列出键名。图像 key 同理。不要只读 SettingsStore 的密文，否则内存回退模式下会误报缺配置。
- 图像 prompt：用 spec §5.2 的固定风格模板 + `visual_anchor` + `scene.description`；`n:1`、`size:2048*1536` 由 20 固定。
- 场景规划来自 `RawStoryOutput.scenes`；保存时 `description` 落 `story_illustrations.description`；`after_paragraph` 落库。
- 临时文件：每个场景 `saveTemp(generationId, sceneIndex, bytes, ext)`；重试同场景覆盖/新 attempt 文件命名由 18 决定，避免误用旧图。
- 错误语义：`E_BUSY`、`E_NOT_FOUND`、`E_INVALID_STATE`、`E_CONFIG_MISSING`、`E_VALIDATION_FAILED`（自动重写后仍不合格，`details.issues` 为诊断）、`E_ILLUSTRATION_FAILED`（ready=0）、`E_CANCELLED`（对已取消会话执行 retry/skip）；`failed` 保留诊断供重试。
- 取消：设置 abort controller；
  - 设置 abort controller；
  - 文本/图像请求收到 signal；
  - 删除该 generation 临时目录；
  - 发 `cancelled`；释放 `currentSession`。
- 失败保留：`failed` 会话仍占用 busy；重试使用同一 generationId；取消后释放。
- `retryGeneration` 的 validation 阶段：保留上次 `details.issues`，13 的重试模板追加诊断；不重新抽种子。
- `retryGeneration` 的 illustration 阶段：只对 `failed`/`pending` 且无 ready 文件的场景重跑；已 ready 的不重画；文本客户端零调用。
- 部分插图：2 ready + 1 skipped → done，只保存 2 张；封面取最小 scene_index（即使 skipped 更小）。
- 保存故事记录：所有字段从 RawStoryOutput/输入/快照/自检/字数/时间派生；`seed_json` 灵感模式为 NULL；`self_check_json` 全量；`prompt_version` 常量。
- `list` 投影不返回 `one_liner/ending_form/visual_anchor/seed/self_check`；`load` 按 spec §6.2 返回，不含诊断/去重字段。
- `buildPrintDocument`：
  - blocks 顺序：段落 0..n，每段后按 `afterParagraph` 插入对应插图（若多图同锚点不允许，schema 唯一约束保证）；
  - 标题、meta、includePinyin 回显；
  - 不生成拼音；拼音由 24/29 的注音器重算。
- 事件 payload 严格按 11 的类型；`failed.error` 是 `ServiceError`；`canRetry: true`。
- 日志：记录 generationId、阶段、场景状态、耗时；不记录提示词全文、密钥、图片 URL 签名。

## 验收标准

- [ ] 合法 fixture：一次文本调用成功、零重写；事件顺序 `generating → validating → illustrating → done`；保存恰好一次。
- [ ] 文本 HTTP 失败：图像客户端零调用；`failed(stage='text')`；无故事行；手动重试重跑文本。
- [ ] 校验失败：一次自动重写；第二次仍失败 → `failed(stage='validation')`；图像客户端零调用；文本调用恰 2 次。
- [ ] 文本通过、全部插图失败：`failed(stage='illustration')`；无故事行；重试只重跑插图，文本调用次数不增加。
- [ ] 部分插图可用：2 ready + 1 skipped → done；只保存 ready；封面取最小 scene_index。
- [ ] 跳过规则：attempt <2 调用 `skipIllustration` → `E_INVALID_STATE`；attempt ≥2 允许；最后一张的服务端跳过行为有测试（UI 约束在 28）。
- [ ] 取消：中止请求、删除临时目录、发 `cancelled`、释放 busy、无故事行；`failed` 也可取消。
- [ ] 忙：进行中或失败态再次 `generate` → `E_BUSY`；取消后允许。
- [ ] 配置快照：会话中修改设置不影响本次请求；缺配置 → `E_CONFIG_MISSING` 且 `details.missing` 正确。
- [ ] 换一篇：`regenerate=true` 时避免清单含最近 5 篇（含当前篇）且字段正确；同一灵感保留年龄带与灵感；随机惊喜重新抽种子；`regenerate=false` 无避免清单。
- [ ] 只存成品：失败、取消、退出都不进 `list`，也不进避免清单。
- [ ] 成品字段完整：`stories` 与 `story_illustrations` 行正确；`word_count` 为 CJK 计数；`seed_json` 灵感模式 NULL；`self_check_json` 全量；`prompt_version='1'`。
- [ ] 保存顺序：临时图先移到最终目录，再单事务插入；DB 失败删除最终目录且无故事行。
- [ ] `list` 按 `created_at DESC`；标签筛选委托 17；`load` 不含诊断/去重字段；URL 用 `storyImageUrl`。
- [ ] `buildPrintDocument` 块顺序正确（段落与插图按 `afterParagraph` 交错）；meta.createdAt/ageBand/tags/wordCount 正确；includePinyin 回显。
- [ ] `exportLibrary` / `importLibrary` 委托 22，不重复实现；返回值透传。
- [ ] 事件订阅：`subscribe` 返回退订；订阅者抛异常不影响管线；无 token 级流式。

## 测试映射

- spec 覆盖 B 的全部条目、C 的种子/避免清单在管线中的使用、§6.1 方法契约、§4.4 重写、§4.8 换一篇。
- 17 的真实 SQLite 测试负责仓储；本票用 fake repo 断言调用次数与顺序。

## 工件引用

- [spec.md](../spec.md) §3、§4、§6.1
- [06 提示词设计终稿](../design/06-story-prompt-system.md) §1（管线）、§3（模板）、§4（校验）
- [ADR-0001](../../../docs/adr/0001-persist-only-finished-stories.md)

## 风险

- 状态机与保存顺序强耦合；不要为了「先让 UI 跑起来」提前发 done 或提前写库。
- 重试路径容易重复计数文本/图像调用；测试必须断言客户端调用次数。
- 跳过最后一张在服务端允许、UI 禁止，两个层不能互相假设；28 的 E2E 必须覆盖。
- 图片字节大（约 5.9 MB/张），fake 时用小字节；真实保存顺序与回滚仍需 18/22 的临时目录测试配合。
- 本票不应引入新依赖；需要新依赖时停下报告。

## Comments

- Date: 2026-12-03
- Merge: `db54ac5`
- 验证：状态机与事件顺序、文本闸门与一次重写、插图并行/重试/跳过、取消、配置快照、换一篇避免清单、入库顺序与回滚、list/load/打印投影、归档委托；63 用例。
- 说明：实现者撞回合上限中断；PM 核磁盘后确认提交完整、611 测试全绿并合并。code-review 修复两处缺陷：core 对 `retryDownload` 任意错误回退重提（重复计费）、并行场景共用全局最近 URL（插图错配）——改为按场景 `retryKey` 隔离且 core 不再自行重提（`faf9429`）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
