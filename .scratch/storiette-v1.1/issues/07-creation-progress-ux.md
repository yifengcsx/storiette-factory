# 07 创作进度与失败体验

Type: grilling
Status: resolved
Blocked by: 01
Label: wayfinder:grilling

## Question

基于 01 取证，拍板创作过程的可见状态与失败体验：

1. 进度粒度：现有四阶段（generating/validating/rewriting/illustrating）内，是否展示更细步骤（如「已请求文本接口」「等待第 2 次自检」「第 2/3 张插图生成中」）。
2. 等待对象与时间：是否显示已耗时、当前在等什么（文本接口/校验/图像排队/重试）、单步预期上限；是否允许取消。
3. 失败屏：必须展示哪些信息（阶段、错误类型、已耗时、是否可重试/跳过、下一步建议）；沿用现有 `safeServiceMessage` 脱敏。
4. 长时间静默：超过阈值无事件时的心跳/安抚文案与不确定进度态；是否提示「可继续等待或取消」。
5. 与每场景插图槽位 UI、重试/跳过按钮的整合；四阶段文案是否保留。
6. 验收口径：各状态转换与文案由测试锁定；失败屏不泄露路径/密钥/堆栈。
7. 恢复入口：若窗口重载/关闭后出现「已知有会话但无句柄可取消」的情形（01 的代码推断风险），是否需要恢复/取消入口；若需要，会话句柄是否跨窗口持久化。

## 01 取证要点

- 3/3 真实失败均为文本单次调用耗满 120s（`E_TEXT_API`，无 HTTP status）；成功文本耗时 78–86s。文本等待期间**零事件**。
- 超时在 UI 被显示为「网络错误」；`details.reason=timeout` 已有值，但 `studio-state.ts:127-146` 只消费 `missing`，未区分超时/网络/鉴权。
- `validating/rewriting` 实测仅 1–4ms，几乎不可见；失败事件不含耗时/attempt；`story.phase.elapsedMs` 是会话起点计时（重试后会变 91.8min），不能直接展示。
- 插图槽位只有状态与 attempt，没有「已等 N 秒 / 第几次轮询」；插图理论最长单场景 480s（含 429 退避约 723s）。
- 研究文档：[research/01-creation-failure-forensics.md](../research/01-creation-failure-forensics.md)。

## Context

- 事件：`src/core/contracts/types.ts:92-110`；阶段文案：`src/renderer/src/views/studio-state.ts:9-19`。
- UI：`src/renderer/src/views/Studio.tsx`（进度条 844–869、失败屏 1228–1260）；槽位规则：`studio-state.ts:61-103`。
- 取证件：`.scratch/storiette-v1.1/research/01-creation-failure-forensics.md`（01 票产出）。

## Answer

- **文本等待**：生成中显示本地已耗时（每秒刷新）＋当前在等什么（文本接口/自检/画插图）；60 秒后出现安抚文案「响应较慢，仍在等待；可以继续等待或取消」；不做假百分比/倒计时。计时从最近一次 `state` 事件（含重试）起算。
- **失败屏**：`failed` 事件增加结构化 `reason`（timeout/network/auth/rate_limit/validation/illustration/internal）与本次运行 `elapsedMs`；失败屏显示阶段、中文原因（超时说「等待超时」而非「网络错误」）、已耗时、重试/修改灵感/前往设置；保留现有脱敏。`elapsedMs` 从本次生成/重试起算，不复用 `story.phase.elapsedMs`（会话起点，重试后会变成 91.8 分钟）。
- **插图进度**：每个槽位显示本地已耗时与第 n 次尝试；顶部显示「已完成 x/y 张」（ready 计数；skipped 单独标注）；失败槽位继续支持重试/跳过；不新增后端轮询事件。
- **恢复入口**：新增只读查询 `story:get-active-generation`（返回 `{ generationId, phase, failureStage? } | null`，失败会话也返回），Studio 挂载时查询；若有会话，显示恢复横幅——进行中→「继续等待/取消」，失败→「重试/取消」；有未完成会话时禁用「开始创作」。不跨应用重启持久化（退出即失，ADR-0001）；横幅不显示会话总时长。查询不携带配置/密钥。
- **契约与文案**：`failed` 事件加 `reason`/`elapsedMs`；新增第 17 个 IPC 通道 `story:get-active-generation`（02 已加第 16 个 `story:delete`），同步 preload 与 `IpcInvokeMap`/validator/handler；生成中摘要显示年龄带＋模式＋主题方向/主角类型（若有），替换现在不准确的「随机惊喜：由模型自选题材」；保留四阶段模型，`validating/rewriting` 仍归「自检」步、不新增可见阶段。
- **已核实**：失败屏的「修改灵感」与「前往设置」都会先取消旧会话（`Studio.tsx:463-493`），不会撞 `E_BUSY`；本次只补窗口重载后的恢复入口。
- **验收/测试**：文本等待每秒计时；60 秒安抚文案；失败屏区分超时/网络/鉴权/限流/校验/插图并显示本次耗时；插图槽位显示已耗时/尝试/完成数；窗口重载后可恢复/取消/重试；取消无泄漏定时器；纯函数与事件契约测试；E2E 用假时钟与假事件（不发起真实 AI）。
- **不做**：假百分比、逐 token 流式、后端心跳、跨应用重启持久化、全局看门狗（08 另定）。
- **研究依据**：[research/01-creation-failure-forensics.md](../research/01-creation-failure-forensics.md)。