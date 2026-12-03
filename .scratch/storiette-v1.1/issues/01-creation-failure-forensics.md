# 01 创作卡住与失败取证

Type: research
Status: resolved
Blocked by: 无
Label: wayfinder:research

## Question

查明真实使用中「正在创作…」长时间停留后最终失败的原因面，为 07（状态展示）与 08（成功率）提供证据：

1. 找到并读取本机真实应用日志（优先 `~/Library/Application Support/小故事工坊/logs/main.log`，其次 `~/Library/Application Support/storiette-factory/logs/main.log`；如有归档日志一并查看），定位最近一次异常长耗时后失败的生成会话：失败阶段、错误码/消息、各阶段耗时、重试轨迹、插图各场景状态。若日志不可得或已轮转，明说并列出查过的路径。
2. 按代码路径枚举从点击「创作」到 `failed` 事件的全部失败面与当前超时/重试参数：文本请求（120s、无自动重试）、JSON 解析、质量闸门二次校验、图像提交/轮询/下载、入库。
3. 判断哪些失败面会表现为「长时间卡住」而非快速失败（如等待 120s 超时、轮询 120s、多场景串行/并行等待），并估算最长可能静默时长。
4. 基于代码与日志评估各失败面对成功率的影响；不得发起任何真实付费 AI 调用。

产出：`.scratch/storiette-v1.1/research/01-creation-failure-forensics.md`，每条结论附代码路径＋行号或日志摘录；日志摘录必须脱敏（不得出现 API key、Authorization、Base URL 中的凭据）。

## Context

- 编排与两段文本调用：`src/core/story-service/story-service.ts:116-157`、`223-288`；校验后进插图 `352-374`；并行场景 `376-384`；入库 `386-447`。
- 文本客户端：`src/main/ai/text-client.ts:7,135-149`；图像客户端：`src/main/ai/image-client.ts:14-21,174-218,227-269`。
- 场景不自动重试：`src/core/story-service/illustration-runner.ts:78-131`；按场景 `retryKey` 隔离与不回退重提见 `illustration-runner.ts:15-17,144`、`image-client.ts:64-70,287-311,452-464`。
- 事件粒度：`src/core/contracts/types.ts:92-110`；失败事件：`src/core/story-service/story-service.ts:645-667`；失败文案过滤：`src/renderer/src/views/studio-state.ts:148-164`。
- 日志写入：`src/main/index.ts:52,56`（`<userData>/logs`）、`src/main/logging/file-logger.ts`。
- 已知风险：真实日志可能含用户接口地址；摘录只保留主机名/错误类型，不保留 key 与完整 URL。

## Answer

- 结论：本机日志中 7 个真实会话、3 次失败，**3/3 均为文本接口单次调用耗尽 120s 本地超时**（`E_TEXT_API`，无 HTTP status；耗时 120.005–120.007s），失败阶段均为 `text`；同一时段网络/鉴权/配置正常（测试连接 0.6–2.7s 全通过）。用户看到的却是「网络错误」。
- 结构性证据：成功样本文本耗时 78.2 / 79.4 / 85.7s，占 120s 预算 65–72%；正文 516–712 字，有效速率 6.5–9.1 汉字/秒；按 800 字硬上限与 6.5 字/秒需约 123s > 120s。**不是偶发抖动，是阈值离产出下限太近。**
- 其它失败面（本样本 0 次，代码可证）：文本二次重写最长 240s；插图单场景理论最长 480s（含 429 退避约 723s）；全流程无全局看门狗，理论最坏约 16 分钟；入库 2–3ms 不会卡。
- 对 07：超时/网络/鉴权未在 UI 区分（`details.reason` 已有值但未消费）；文本等待期间零事件；`validating/rewriting` 实测 1–4ms 不可见；`failed` 事件无耗时/attempt；存在「窗口重载后已知有会话但无句柄可取消」的代码推断风险。
- 对 08：第一优先级是文本 120s 阈值；文本超时重试有重复计费风险；质量闸门/插图失败的日志归因字段缺失，量化前需补日志。
- 详细证据、脱敏时间线、失败面清单与行号：[research/01-creation-failure-forensics.md](../research/01-creation-failure-forensics.md)。