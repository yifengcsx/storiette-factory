# 小故事工坊 · v1.1 迭代升级地图

Label: wayfinder:map
Status: resolved

## Destination

六项 v1.1 改进的决策包——书架删除、随机惊喜方向性、App 图标、年龄带扩展、人类主角机制、创作状态与成功率：每项的用户可见行为、数据/契约影响、失败与验收口径、明确不做项全部拍板，使一次 /to-spec 会话仅凭本图与票面即可成稿。本图不写 spec、不改代码。

## Notes

- **范围（2026-12-04 已拍板）**：六项全部进入 v1.1 同一张图；不预设优先级，顺序由依赖决定。
- **硬约束**：v1.0.0 已发布（`main` b5e166e；tag `v1.0.0`→7902524）。升级后既有书架（SQLite＋插图文件＋导出 ZIP）可用、数据零丢失；删除只作用于用户明确确认的故事；旧导出包仍可导入；导入为备份恢复语义——旧包中存在的已删故事会被恢复（删除只影响当前库，不引入墓碑）。
- **发布边界**：本图止步 /to-spec 前置；打包配置入库、签名/公证、自动更新、实际发布执行与分发不在本图。
- **终点机制**：/to-spec 不访谈，只把当前对话合成为 spec；因此每票 Answer 必须自足（行为/数据/契约/验收/不做项）。测试接缝由 /to-spec 成稿时与用户确认。
- **票型**：research（AFK，产出放 `research/`）、grilling（HITL，用户本人参与）、prototype（HITL，产出可反应的具体物）、task（核对/手续）。
- **付费边界**：真实 AI 调用不进自动化测试；如某票需要真实生成样篇对比，须先获用户授权并约定预算。
- **已知代码事实（票面已引用）**：书架 IPC 无删除通道；角色池 24 项中 22 个动物；年龄带仅 6–7/8–10 两档；进度仅阶段级＋每场景插图状态；仓库无自定义图标与打包配置。
- **交叉引用**：03（惊喜方向性）与 06（人类主角）在「主角类型可否定向」上必须一致；08（成功率）不得破坏既有「按场景 retryKey 隔离、core 不回退重提」的防重复计费决策。
- **参考**：`GLOSSARY.md`、`docs/adr/0001-*`、`docs/adr/0002-*`、`.scratch/storiette-mvp/spec.md`、`.scratch/storiette-v1-release/map.md`。
- **研究产出**：`.scratch/storiette-v1.1/research/`；不另开远端分支（2026-12-04 用户确认）。
- **交接清单**：[handoff-to-spec.md](handoff-to-spec.md)（09 产出；/to-spec 的入口）。

## Decisions so far

<!-- 一行一票：closed 票的名称、链接、一句话结论 -->

- [01 创作卡住与失败取证](issues/01-creation-failure-forensics.md)：3/3 真实失败均为文本调用耗满 120s（`E_TEXT_API`，无 HTTP status）；成功文本耗时 78–86s，800 字目标下 120s 结构性不足；超时被 UI 显示为「网络错误」；失败归因日志字段缺失。
- [02 书架删除行为与边界](issues/02-library-delete.md)：书架卡片右上角图标＋复用确认框；单篇硬删、无回收站/撤销/批量；先删 DB（级联）再清插图目录；导入旧备份按恢复语义可复活已删故事。
- [03 随机惊喜方向性引导](issues/03-surprise-directionality.md)：25 个主题标签按簇分组、最多选 3 个、内联可展开；主标签从所选均匀抽（最近占用时可回退），其余作软提示；带方向的换一篇移除「主标签不得最近相同」；新增 `preferredTags` 契约与 nullable `preferred_tags_json` 列。
- [04 App 图标方向与候选稿](issues/04-app-icon.md)：选定 A 角色母题（小狐狸与书）；以 1024 方形母版导出 `.icns`（不预切圆角）；生产资产放 `resources/`；macOS 用 App Bundle/Dock 图标，`BrowserWindow.icon` 不适用。
- [05 年龄带扩展](issues/05-age-bands.md)：重切 6–7/8–9/10–12（旧 8–10 只读）；6–7 硬 300–600、8–9 400–600/硬 300–650、10–12 600–850/硬 500–900；12 条红线全局＋分带附款；8–9 排除失去/身份与归属；五簇按带加权；v1.1 提示词文档、`PROMPT_VERSION=2`。
- [10 年龄带写作参数取证（8–9 / 10–12）](issues/10-age-band-parameters.md)：8–9 目标 400–600/硬 300–650，10–12 目标 600–850/硬 500–900；12 条红线全局＋分带附款；8–9 的失去/身份与归属不主动抽；1000 字需 08 先放宽 120s。
- [06 人类主角机制](issues/06-human-protagonists.md)：随机惊喜加「不限/人类/动物」三选（默认不限）；角色池扩为 24 动物＋16 人类（40%）；提示词示例与 `visual_anchor` 去动物化；新增 `protagonistType` 契约、不加 DB 列；付费样篇留到实施期真实冒烟。
- [07 创作进度与失败体验](issues/07-creation-progress-ux.md)：文本等待加本地计时/在等什么/60 秒安抚；失败事件加 `reason`＋本次 `elapsedMs`，超时不再显示「网络错误」；插图槽位加已耗时/完成数；新增 `story:get-active-generation` 恢复横幅（不跨应用重启）；四阶段模型不变。
- [08 生成成功率改进策略](issues/08-generation-success-rate.md)：文本超时 120s→180s、超时不自动重试；429 自动退避 1 次；JSON/校验保持 2 次；插图保持手动重试/跳过；不新增断点续传；补失败归因日志；测试连接 30s＋文案；实施期 900 字压测（不足升 240s）。
- [09 决策包完整性核对与 /to-spec 交接清单](issues/09-decision-package-check.md)：六项决策全部覆盖、跨项无矛盾、雾已清空；产出 `handoff-to-spec.md`；地图收口，可开 /to-spec。

## Not yet specified

（暂无）

## Out of scope

- 打包配置入库、签名/公证、自动更新、实际发布执行与分发。
- Windows/Linux 适配；服务端化、多用户、云同步。
- 更换 AI 服务商或模型（成功率只在现有链路内优化）。
- 重写 v1.0.0 已发布历史（tag/Release/发布说明）。
- 直接实现代码与 spec 撰写（/to-spec 及实施另行进行）。