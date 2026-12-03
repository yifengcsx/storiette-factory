# 小故事工坊 v1.1 · /to-spec 交接清单

- 地图：[map.md](map.md)（09 收口后 `Status: resolved`）
- 日期：2026-12-04
- 终点：六项 v1.1 改进的决策包，供一次 /to-spec 会话合成 spec
- 决策来源：01–08、10 全部 resolved；09 本票核对
- 研究证据：[01-creation-failure-forensics.md](research/01-creation-failure-forensics.md)、[10-age-band-parameters.md](research/10-age-band-parameters.md)
- 术语：[GLOSSARY.md](../../GLOSSARY.md)

## 1. 决策摘要

### 1.1 书架删除（[02](issues/02-library-delete.md)）
- **行为**：书架卡片右上角独立图标按钮（hover/focus 显现）＋复用 `ConfirmDialog` 模式；单篇硬删、二次确认、不可恢复；不做回收站/撤销/批量；删除成功后重拉书架，不做乐观删除。
- **数据/契约**：新增第 16 个 IPC 通道 `story:delete`（入参 `StoryIdInput`，出参 void）；`StoryService.deleteStory`；`StoryRepository.deleteStory(storyId)`。先删 DB（`stories` 行＋`story_illustrations` 级联），成功后调用现有幂等 `illustrationStore.deleteFinal(storyId)` 清插图目录；文件清理失败只记日志、启动孤儿清扫兜底。
- **导入语义**：导入保持「备份恢复」——按 id 合并、已存在跳过；旧包中存在的已删故事会被恢复；不引入墓碑。
- **验收**：DB 行/级联行/插图目录消失；卡片、计数、空态正确；DB 失败时故事仍在且有错误；旧导出包可导入；仓储删除＋级联、IPC validator/handler、E2E 删除流程。

### 1.2 随机惊喜方向性（[03](issues/03-surprise-directionality.md)）
- **行为**：25 个主题标签按五簇分组 chip，最多选 3 个，内联可展开；主标签从所选均匀抽（优先避开最近 5 篇；全被占用时回退到完整所选）；其余所选作为「倾向主题」软提示，不硬校验；「换一篇」带方向时移除「主标签不得与最近一篇相同」一句，其余去重保留；不选＝纯随机一键。
- **数据/契约**：`GenerateInput.preferredTags?: ThemeTagName[]`（1–3、去重；仅 surprise；灵感忽略）；`preferred_tags_json` nullable 列（向前兼容迁移；旧行 NULL）；导出清单带可选字段，旧包可导入，缺失视为 null；种子 JSON 保持纯采样结果。
- **验收**：不选时分布不变；选了主标签∈所选；全部所选被最近占用时仍从所选抽；迁移/round-trip/旧包导入；`sampleSeed`、`normalizeGenerateInput`、`renderUserMessage`、E2E 输入断言。

### 1.3 App 图标（[04](issues/04-app-icon.md)）
- **选定**：A 角色母题（小狐狸提灯坐书堆）。1024 方形母版：[candidate-a-character.png](assets/04-icon/candidate-a-character.png)；对比图：[candidates-contact-sheet.png](assets/04-icon/candidates-contact-sheet.png)。
- **生产**：以 1024 母版导出 `.iconset` 10 个条目（16/32@1x@2x、128/256/512 各 1x/2x，最终 1024），`iconutil` 生成 `icon.icns`；iconset 保持方形、不预切圆角；只做轻微锐化、不重绘。
- **落点**：生产资产放 `resources/icon.icns`＋`resources/icon.png`（`/build/` 被 gitignore）；macOS 用 App Bundle/Dock 图标，`BrowserWindow.icon` 不适用；未来打包用 `mac.icon: resources/icon.icns`（发布另图）。
- **边界**：本图不接入应用、不加打包配置；实施时把选定母版复制到 `resources/`。

### 1.4 年龄带扩展（[05](issues/05-age-bands.md)＋[10](issues/10-age-band-parameters.md)）
- **行为**：重切为 `6-7` / `8-9` / `10-12`；旧 `8-10` 仅作只读旧值（旧故事保留原值展示，新故事不再提供，新生成输入拒绝 `8-10`）；选择器默认 6–7，不跨重启记忆。
- **参数**：6–7 冻结（硬 300–600）；8–9 目标 400–600、硬 300–650、句长 12–17/25、1600 字/92%、社交痛苦一次且被看见；10–12 目标 600–850、硬 500–900、句长 15–20/30、2500 字/95%、复杂社会冲突双视角。
- **红线**：12 条全局底线＋分带附款；8–9 收紧第 1/3/7/8/9/12 条＋社交痛苦限额；10–12 放宽死亡事实/家庭背景/语言/结构，新增「复杂社会冲突双视角」「网络与隐私」。
- **主题/采样**：8–9 随机池排除「失去」「身份与归属」（显式方向选择时允许，但强加具体化支架）；10–12 全 25 可用；纯随机五簇权重按带（8–9 顽童30/爱30/自然20/自我15/社群5；10–12 顽童15/爱25/自然15/自我25/社群20；6–7 等权）；`preferredTags` 优先于年龄带权重。
- **提示词/文案**：另立 v1.1 提示词设计文档（不改写 v1.0.0 的 06 历史），一致性测试指向新文档；`PROMPT_VERSION` 升一次（建议 2；与 06 合并）；产品文案从 6–10 改为 6–12，不写年级标签。
- **验收**：每带参数/硬边界单测；旧值标签/导出兼容；900 字压测由 08 承接；不做 30–50 篇付费校准（实施后可选、需授权）。

### 1.5 人类主角（[06](issues/06-human-protagonists.md)）
- **行为**：随机惊喜区三选「不限（默认）/ 人类 / 动物」，与 03 主题 chips 并列；灵感模式不生效；换一篇沿用；不跨重启记忆。
- **角色池**：24 动物＋16 人类（40%）；人类男女均衡、含中性名（小满、阿禾、果果、小北、乐乐、安安、小舟、小树、米米、朵朵、小雨、星星、天天、小川、阿布、圆圆为示例，最终名单 spec 定稿）；不用经典专名；提示词明确不按性别分配性格/能力。
- **采样**：`sampleSeed` 增加 `protagonistType`；`human`/`animal` 过滤子池，`any` 用并集；与 03 的 `preferredTags`、05 的年龄带权重相互独立。
- **提示词去动物化**：JSON 示例换人类小孩；`visual_anchor` 改「发型/发色（或毛色）、服装、标志物」；测试连接图换中性/人类示例；并入 05 的 v1.1 文档，`PROMPT_VERSION` 共用。
- **契约**：`GenerateInput.protagonistType?: 'any' | 'human' | 'animal'`（默认 any，仅 surprise）；不加 DB 列（seed 角色可审计）。
- **验收**：角色池 24+16、三类型采样、提示词、`normalizeGenerateInput`、E2E 输入断言；人类插图一致性留到实施期真实冒烟（需授权）。

### 1.6 创作状态与成功率（[07](issues/07-creation-progress-ux.md)＋[08](issues/08-generation-success-rate.md)）
- **07 行为**：文本等待显示本地已耗时＋在等什么＋60 秒安抚；失败屏显示结构化原因（timeout/network/auth/rate_limit/validation/illustration/internal）＋本次运行耗时，超时不再显示「网络错误」；插图槽位显示已耗时/尝试/完成数；新增第 17 个通道 `story:get-active-generation`，窗口重载后显示恢复横幅（进行中→继续等待/取消；失败→重试/取消），有未完成会话时禁用「开始创作」；不跨应用重启持久化；四阶段模型不变。
- **07 契约**：`failed` 事件加 `reason`/`elapsedMs`（本次运行起算，不复用会话起点的 `story.phase.elapsedMs`）；生成中摘要显示年龄带＋模式＋主题方向/主角类型。
- **08 行为**：文本超时 120s→180s；超时不自动重试（避免重复计费），失败后手动重试；429 自动退避 1 次（1s），其他错误不自动重试；JSON/校验保持最多 2 次调用、不加第三次、不放宽质量闸门；插图保持手动重试/跳过，不做自动场景重试；不新增断点续传/跨重启持久化；测试连接独立 30s 超时＋文案「只验证连接，不预测长故事耗时」。
- **08 日志**：`story.failed` 记 stage/reason/elapsedMs；`story.illustration.failed` 记 reason/code/message（脱敏）；`ai.text.failed` 记 reason；与 07 共用枚举。
- **08 验收**：实施期由用户授权做 2–3 篇 850–900 字真实压测；任一篇 >180s 则升 240s；在此之前 10–12 不抬到 1000；900 字以内不再因 120s 结构性超时失败；自动化测试不发起真实 AI。

## 2. 跨项契约与集成

- **IPC 通道**：15 → 17。02 新增 `story:delete`；07 新增 `story:get-active-generation`。同步 preload 白名单、`IpcInvokeMap`、validator、handler；更新 `ipc.ts` 的「15 个通道」注释。
- **Core 契约**：`GenerateInput` 加 `preferredTags?`、`protagonistType?`；`AgeBand` 加 `8-9`/`10-12` 并保留 `8-10` 旧值；`GenerationEvent.failed` 加 `reason`/`elapsedMs`；`StoryService.deleteStory`；`StoryRepository.deleteStory`。
- **DB**：`preferred_tags_json` nullable（03）；`age_band` 是 TEXT 无 CHECK，**不需要**为年龄带迁移；`protagonistType` 不落库；旧值 `8-10` 照常读/展示/导出/导入。
- **采样优先级**：`preferredTags` 优先（03）；无方向时按年龄带五簇权重（05）；`protagonistType` 只过滤角色子池（06）；6–7 等权、8–9 排除「失去/身份与归属」。
- **提示词**：v1.1 设计文档为唯一来源；05/06 的改动合并升一次 `PROMPT_VERSION`（建议 2）；一致性测试指向新文档；v1.0.0 的 06 不改写。
- **产品文案**：README / `package.json` description / 应用内文案从 6–10 改为 6–12；新增年龄带、主题方向、主角类型、删除、失败原因/恢复入口等文案。
- **防重复计费**：按场景 `retryKey` 隔离、core 不回退重提、插图仅 401/403/404/410 重提、文本超时不自动重试、429 单次重试——全部保持。

## 3. 硬约束

- v1.0.0 已发布（`main` b5e166e；tag `v1.0.0`→7902524）；升级后既有书架（SQLite＋插图文件＋导出 ZIP）可用、数据零丢失。
- 旧故事 `ageBand` 保留原值只读；旧导出包仍可导入；导入为备份恢复语义（已删故事可复活，不引入墓碑）。
- 真实 AI 调用不进自动化测试；900 字压测与人类插图冒烟在实施期由用户授权执行；本图不做付费校准。
- 测试连接 30s；故事文本 180s；不改服务商/模型。
- 打包配置入库、签名/公证、自动更新、实际发布执行与分发不在本图。

## 4. 明确不做（Out of scope）

- 打包配置入库、签名/公证、自动更新、发布执行与分发；Windows/Linux；服务端化、多用户、云同步；更换 AI 服务商/模型；重写 v1.0.0 历史；本图内写 spec 或实现代码。
- 删除：回收站/撤销/批量删除；阅读器内删除入口。
- 方向性：按方向硬过滤全部标签；辅主题硬校验；方向标签跨重启持久化；角色/场景细粒度方向（只做主角类型三选）。
- 图标：应用内接线与打包配置（实施期做）。
- 年龄带：6 岁以下；30–50 篇付费校准；分龄画风/自动拼音字号。
- 人类主角：具体角色选择器；按性别分配性格/能力；跨会话记忆；本票内付费样篇。
- 进度/成功率：假百分比、逐 token 流式、后端心跳、跨应用重启持久化、全局看门狗；文本断点续传、第三次文本调用、自动场景重试、放宽年龄/质量闸门。

## 5. 建议的测试接缝候选（仅候选，最终由 /to-spec 与用户确认）

- **最高接缝 `StoryService`（core）**：删除（repository＋illustrationStore）、生成输入（preferredTags/protagonistType/ageBand）、种子采样、提示词渲染、校验、failed 事件。现有测试已大量使用这个接缝，优先复用。
- **纯函数**：`sampleSeed`（方向/权重/类型/回退）、`renderUserMessage`（v1.1 提示词）、`validateStory`/`collectSoftWarnings`（每带硬边界）、`reader-state`/`print-document`（旧值与新值标签）、`studio-state`（reason/elapsed 文案）。
- **端口**：`StoryRepository.deleteStory`＋级联；`IllustrationStore.deleteFinal`（已有测试）；`ImageClient`/`TextClient` 的超时与 429 重试用假客户端。
- **IPC**：`story:delete`、`story:get-active-generation` 的 contract/validator/handler/preload 白名单。
- **渲染层**：书架删除流程走纯函数＋E2E（按 DT18 不加组件测试）；Studio 失败/恢复用假时钟＋假事件 E2E；年龄带/方向/主角类型选择走 E2E 输入断言。
- **人工/付费门槛**：900 字压测、人类插图冒烟、图标 Dock/Finder 检查——实施期做，需用户授权。

## 6. 留给 /to-spec 的问题（非产品决策）

- v1.1 提示词设计文档的最终文件名/位置；`PROMPT_VERSION` 最终值（建议 2）。
- `preferred_tags_json` 的导出清单字段名、导入缺省、迁移版本；与其它迁移的先后。
- `protagonistType` 的最终类型名/枚举值/UI 文案；是否需要额外审计字段。
- 图标 `resources/` 路径与 `.icns` 生成脚本/提交方式。
- 900 字压测的模型/端点与预算；用户授权时点。
- 是否为导入恢复语义补一页 ADR（02 遗留提议）。
- 测试接缝的最终确认（按 /to-spec 流程与用户确认）。

## 7. 结论

六项改进的行为、数据/契约影响、失败与验收口径、明确不做项均已覆盖；跨项无矛盾（IPC 通道数、`PROMPT_VERSION`、`reason` 枚举、采样优先级已对齐）；地图 `Not yet specified` 已清空；`Out of scope` 准确；无缺口需回开票。地图收口，可开 /to-spec。