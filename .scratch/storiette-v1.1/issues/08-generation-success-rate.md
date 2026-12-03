# 08 生成成功率改进策略

Type: grilling
Status: resolved
Blocked by: 01
Label: wayfinder:grilling

## Question

基于 01 取证，拍板生成成功率的改进策略（边界已于 2026-12-04 与用户确认：只在现有服务商/模型链路内优化，不换模型/服务商）：

1. 文本阶段：120s 超时是否调参；超时/网络错误是否自动重试一次；JSON 解析失败后的重试与提示词加固。
2. 质量闸门：二次校验仍失败后的策略（失败/降级/交由用户决定）。
3. 图像阶段：提交/轮询/下载的超时与自动重试；场景级失败是否自动重试；降级（跳过/少图）规则的边界。
4. 断点续传/会话恢复：是否需要（失败后从已完成场景继续，不重复计费）。
5. 成本与耗时：自动重试的上限与预算；必须保持既有「按场景 retryKey 隔离、core 不回退重提」的防重复计费决策。
6. 验收口径：失败面清单与目标改善（以 01 的证据为基线）；不得为提升成功率放宽适龄/质量闸门。
7. 失败归因日志：是否随本次补齐（`story.failed` 的 message/details/issues、插图失败的 code/message、`ai.text.failed` 的 reason），作为量化与验收的前提。

## 01 取证要点

- 3/3 真实失败均为文本单次调用耗满 120s（`E_TEXT_API`）；成功文本耗时 78.2 / 79.4 / 85.7s，占 120s 预算 65–72%。
- 按 800 字硬上限与实测最低 6.5 汉字/秒，写满需约 123s——**120s 阈值结构性不足**，不是网络抖动。
- 文本超时属于「请求已发出、结果未知」，自动重试可能重复计费；429/连接前失败相对安全。
- 插图本样本 0 失败（并行约 8.4s），入库 2–3ms；理论最坏：提交 363s（含 429 退避）、轮询 120s、下载 240s。
- 日志归因缺口：`story.failed` 只记 code；`story.illustration.failed` 无错误码/message；`ai.text.failed` 无 reason。
- 研究文档：[research/01-creation-failure-forensics.md](../research/01-creation-failure-forensics.md)。

## Context

- 文本：`src/main/ai/text-client.ts:7,135-149`；解析：`src/core/validation/parse-story-json.ts:22-70`；重试原文附注：`src/core/prompt/retry.ts:26-39`。
- 图像：`src/main/ai/image-client.ts:14-21,174-218,227-269,452-464`；场景执行：`src/core/story-service/illustration-runner.ts:78-131`。
- 编排：`src/core/story-service/story-service.ts:223-447`；入库失败清理：`src/core/story-service/save-story.ts:40-110`。
- 既有约束：按场景 `retryKey` 隔离、core 不回退重提（防止重复计费/URL 错配）。
- 取证件：`.scratch/storiette-v1.1/research/01-creation-failure-forensics.md`（01 票产出）。
- 与 05 的联动：10–12 年龄带目标 600–850、硬边界 500–900；需安排一次 900 字压测，确认 120s 文本管线是否足够；1000 字仅在放宽超时后再议（05 已定，2026-12-04）。
- 与 07 的联动：07 已定 `failed` 事件增加 `reason` 枚举（timeout/network/auth/rate_limit/validation/illustration/internal）与本次运行 `elapsedMs`；08 的失败归因日志沿用同一枚举（2026-12-04）。

## Answer

- **文本超时**：单次文本请求 120s → **180s**（`DEFAULT_TEXT_TIMEOUT_MS`）。**超时不自动重试**——请求已发出、结果未知，重试可能重复计费；失败后由 07 的失败屏手动重试。180s 覆盖 900 字、实测最低 6.5 字/秒的 138s 并留余量；若 900 字压测仍不够再升 240s。
- **文本 429**：429 自动退避重试 **1 次（1s）**；其他错误（5xx 等）不自动重试，避免对可能已处理的请求重复计费。重试在文本客户端内完成，失败仍映射为现有错误码。
- **JSON/校验重试**：保持现状——文本最多 2 次调用；JSON 解析失败带原文前 500 字重试；硬校验失败带诊断重试；二次仍失败→失败。不加第三次、不放宽质量闸门。模型 JSON 解析失败归入 `stage=validation`、`reason=validation`；HTTP 响应格式异常仍按文本接口错误处理。
- **插图重试**：保持手动重试/跳过；**不做自动场景重试**。429 提交/轮询退避、`retryKey` 按场景隔离、仅 401/403/404/410 重新提交的防重复计费规则全部不变。01 样本 0 次插图失败，图像不是当前瓶颈。
- **断点续传/恢复**：不新增会话持久化或文本续写。插图失败已保留 ready 场景，`retryGeneration(stage='illustration')` 只重跑无图场景；窗口重载由 07 的恢复入口承接；应用退出即失会话（ADR-0001）。
- **失败归因日志**：`story.failed` 记 `stage/reason/elapsedMs`（本次运行起算）；`story.illustration.failed` 记 `reason/code/message`（脱敏，不含 key/URL）；`ai.text.failed` 记 `reason/status/durationMs`。`reason` 与 07 共用同一枚举；脱敏沿用现有 logger。
- **测试连接**：与故事生成超时解耦——测试连接保持短超时（**30s**），文案注明「只验证连接，不预测长故事耗时」；故事生成用 180s。
- **900 字压测**：实施期由用户授权做 2–3 篇真实生成（10–12 带、850–900 字），测量文本耗时；若任一篇 >180s 则升 240s；在此之前不把 10–12 目标抬到 1000。压测结果不阻塞 /to-spec，但作为实施验收门槛；自动化测试不发起真实 AI。
- **验收**：900 字以内不再因 120s 结构性超时失败；不承诺总体成功率百分比（样本小）；不放宽适龄/质量闸门。测试覆盖 180s 常量、429 单次重试、超时不自动重试、日志字段、测试连接 30s 与文案；E2E 用假时钟。
- **研究依据**：[research/01-creation-failure-forensics.md](../research/01-creation-failure-forensics.md)、[research/10-age-band-parameters.md](../research/10-age-band-parameters.md)。