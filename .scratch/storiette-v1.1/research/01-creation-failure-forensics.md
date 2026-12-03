# 01 创作卡住与失败取证

Type: research（wayfinder）
Status: 完成取证
取证日期: 2026-12-04
范围: v1.0.0 已发布代码（`main` b5e166e）＋本机真实运行日志（只读）

标记约定：**[实测]** = 本机日志/数据直接读出；**[代码]** = 源码可证；**[推断]** = 由前两者推理、样本外推，需保留不确定性。

---

## 0. 一句话结论

本机唯一一次「长时间卡住后失败」的真实形态是**文本接口单次调用耗尽 120s 本地超时**：3 次失败全部在 120.0s 整点触发，失败阶段均为 `text`，错误码均为 `E_TEXT_API`，用户看到的文案是「网络错误」。同一时段文本接口的「测试连接」（短提示）全部 <3s 成功，说明**慢在长输出生成，不在鉴权/网络/配置**；而成功故事的文本耗时已达 78–86s，占 120s 预算的 65–72%。插图阶段在本样本中从未失败（3 个成功会话均为 8.1–8.8s 出图），入库耗时 2–3ms。所以「卡很久才失败」的等待路径排序是：**文本 120s 超时 ≫ 文本二次重写 240s（未观测）＞ 插图单场景 8–12 分钟（未观测）＞ 入库（毫秒级，不会卡）**。

---

## 1. 日志可用性与查过的路径

### 1.1 查过的路径

| 路径 | 结果 |
|---|---|
| `~/Library/Application Support/小故事工坊/logs/main.log` | **存在**，178 行 / 27,713 字节，时间跨度 2026-12-02T15:12Z–2026-12-03T19:27Z |
| `~/Library/Application Support/小故事工坊/logs/main.log.1`（轮转文件） | 不存在；目录内只有 `main.log` 一个文件 |
| `~/Library/Application Support/storiette-factory/`（票面备选） | **不存在** |
| `~/Library/Application Support/storiette-factory/logs/` | 不存在 |
| `~/Library/Application Support/Electron` | 不存在 |
| `~/Library/Logs/`（Electron 默认日志位置） | 无「小故事工坊」相关目录 |
| `~/Library/Logs/DiagnosticReports/`（崩溃报告） | 仅有无关条目（ego lite），无本应用崩溃报告 |

轮转未发生：[代码] 单文件阈值 5 MB、超限重命名 `main.log.1`（`src/main/logging/file-logger.ts:6-8,63-74`）；当前 27.7 KB，远未触发，因此**没有归档日志可查，也没有日志丢失**。

日志目录来源：[代码] `<userData>/logs`（`src/main/index.ts:52,56`）。dev 与发布构建共用同一 userData（日志里 `dev:true` 与 `dev:false` 混在同一文件），故 `~/Library/Application Support/小故事工坊` 就是唯一日志源。

### 1.2 旁证数据（同目录）

| 证据 | 读数 | 含义 |
|---|---|---|
| `library.db` | `stories` 3 行、`story_illustrations` 9 行 | 只有 3 篇成品落库，与日志 3 次 `story.done` 吻合 |
| `illustrations/` | 3 个目录 × 3 张 png | 无孤儿目录 |
| `tmp/generations/` | 空 | 3 次失败会话未留下临时图（启动清扫生效，见 `illustration-store.ts:246-323`） |

即：失败会话确实「不落库、不留垃圾」，[代码] 与 ADR 一致（`docs/adr/0001-persist-only-finished-stories.md`「失败、取消和中途退出的会话不留记录」）。

---

## 2. 真实失败会话（日志实证）

### 2.1 全部 7 个生成会话

| # | generationId（前 8 位） | 文本耗时 | 插图 | 结局 | 说明 |
|---|---|---|---|---|---|
| 1 | `c6c4a6de` | 85.7s | 3 张，8.2–8.8s | done（T+94.5s） | 软提示 2 条 |
| 2 | `a8a47af6` | **120.0s 超时** | 未进入 | **failed(text, E_TEXT_API)** | 91.8 分钟后手动重试，22.7s 被用户取消 |
| 3 | `7e0fb771` | **120.0s 超时** | 未进入 | **failed(text, E_TEXT_API)** | 6h59m 后手动重试，19.7s 被用户取消 |
| 4 | `069cf88e` | 21.1s 取消 | 未进入 | cancelled | 用户新建后 21s 放弃 |
| 5 | `44b83dfb` | 78.2s | 3 张，8.4–8.6s | done（T+86.8s） | 软提示 3 条 |
| 6 | `80338176` | 79.4s | 3 张，8.1–8.6s | done（T+88.0s） | 软提示 1 条 |
| 7 | `b5444caf` | **120.0s 超时** | 未进入 | **failed(text, E_TEXT_API)** | 日志最后一条 |

会话总数 7；成功 3、失败 3、用户取消 1。全部为 `mode=surprise`、`ageBand=8-10`、`regenerate=false`。3 次成功与 3 次失败发生在同一天、同一台机器、同一个 v1.0.0 发布构建（[实测] `app.start` 于 08:36:50Z 记录 `version:"1.0.0", dev:false`）。

> **样本量警告**：7 个会话、9 次文本调用，只代表本机一天的使用。下文所有百分比仅作基线，不作为总体成功率。

### 2.2 失败证据（脱敏摘录）

失败 #2（本地时间 16:42–16:44，UTC 如下）：

```
{"ts":"2026-12-03T08:42:59.475Z","level":"info","event":"story.generate.start","context":{"generationId":"a8a47af6-…","ageBand":"8-10","mode":"surprise","regenerate":false}}
{"ts":"2026-12-03T08:42:59.478Z","level":"info","event":"story.text.started","context":{"generationId":"a8a47af6-…","attempt":1}}
{"ts":"2026-12-03T08:44:59.483Z","level":"warn","event":"ai.text.failed","context":{"model":"qwen4-max","code":"E_TEXT_API","durationMs":120005}}
{"ts":"2026-12-03T08:44:59.483Z","level":"error","event":"story.failed","context":{"generationId":"a8a47af6-…","stage":"text","code":"E_TEXT_API"}}
```

失败 #3（`model":"qwen3.8-max"`，`durationMs":120007`）与失败 #7（`model":"qwen4-max"`，`durationMs":120005`）与上条形状完全一致，仅 `model` 与毫秒数不同。

判定：这 3 次不是 HTTP 错误。
- **[代码]** `ai.text.failed` 会带 `status` 字段，仅当错误携带 HTTP 状态码时才有值（`src/main/ai/text-client.ts:105-110,120-127`）；这 3 行都没有 `status`。
- **[代码]** 本地超时由 `setTimeout(..., timeoutMs)` 触发并标记 `timedOut`，随后映射为 `E_TEXT_API /「网络错误」/ details.reason="timeout"`（`text-client.ts:66-73,135-149`）。
- **[实测]** 3 次耗时 120005/120007/120005 ms，与 120s 定时器误差 <10ms；网络层错误不会如此精确贴合。

因此：[实测+推断] 3 次失败都是**本地 120s 超时**，不是 401/429/5xx，也不是 DNS 失败。

### 2.3 用户可见文案（失败屏实际显示什么）

**[代码]** `failed` 事件只携带 `stage / error{code,message,details} / canRetry:true`（`src/core/contracts/types.ts:103-109`），渲染层用 `safeServiceMessage(error.message)` 直接展示（`src/renderer/src/views/Studio.tsx:208-217`；`studio-state.ts:155-164`）。

超时的 `error.message` 是字面量「网络错误」（`text-client.ts:143`），`details = {reason:'timeout',timeoutMs:120000}` 只用于 `describeMissingSettings`，而该函数只认 `missing` 数组（`studio-state.ts:127-146`）→ 返回空。

所以失败屏最终呈现为：

> 生成失败 / 失败发生在 **文本** 阶段。/ **网络错误** / 失败的故事不会写入书架；可以重试，或修改灵感后重新创作。

即：**等了 2 分钟超时，界面告诉用户「网络错误」**，不区分超时、不显示耗时、不提示「刚才是等太久」。这是 07 需要拍板的核心事实。

### 2.4 重试轨迹

| 会话 | 首次失败 | 手动重试 | 重试结果 |
|---|---|---|---|
| `a8a47af6` | T+120.0s（08:44:59Z） | T+91.8min（10:14:46Z），attempt=2 | 22.7s 后用户取消（`E_CANCELLED`, durationMs 22741） |
| `7e0fb771` | T+120.0s（10:17:52Z） | T+6h59m（17:15:05Z），attempt=2 | 19.7s 后用户取消（`E_CANCELLED`, durationMs 19698） |

[实测] 两次重试都没有等到自然结果，均在约 20s 被取消。同一时段 `story.phase` 的 `elapsedMs` 记录为 5506646 / 25153241（即从会话创建起算的 91.8min / 6h59m）——该字段是**会话起点**到当前的时间（`story-service.ts:607-615`），不是本次尝试耗时，日志阅读时容易误判，07/08 若要展示耗时不能直接用它。

[实测] 重试可用性是「内存态」：[代码] `currentSession` 只在 `done`/`cancel` 时释放（`story-service.ts:431-432,581`），`failed` 不释放（`failSession` 645-667 无释放），所以两次重试能发生在失败后 1.5 小时/7 小时——**前提是应用一直没退出**；退出即失（ADR-0001 Consequences）。

### 2.5 插图场景状态（失败会话内）

[实测] 日志中共 9 条 `image.submit`、9 条 `story.illustration.ready`、**0 条 `story.illustration.failed`**。3 个失败会话在 `story.failed` 之前都没有任何 `story.phase: illustrating`、没有 `image.*` 事件——**文本闸门未通过前不触碰图像 API**（[代码] `story-service.ts:104-105` 注释与 352-374 调用顺序）。

成功会话的插图时间线（#5 `44b83dfb`，T0 = `story.phase: illustrating` 的 17:18:10.999Z）：

```
T0+0.31s  image.submit ×3（三个 taskId 在 35ms 内发出）
T0+0.40s  image.poll RUNNING ×3
T0+3.50s  image.poll RUNNING ×3（轮询间隔约 3.1s）
T0+6.62s  image.poll SUCCEEDED ×3
T0+8.42s  image.download 5,582,051 / 6,161,336 / 5,577,744 bytes
T0+8.42s  story.illustration.ready ×3（elapsedMs 8416 / 8448 / 8572，自 runScene 起算）
T0+8.58s  story.saved（3 张，712 字）
```

即：三张并行、约 3.1s 轮询一次、提交到成功约 6.2s、下载 ~5.5–6.2MB 约 1.5s、**入库 3ms**。

---

## 3. 从点击「创作」到 `failed` 的全部失败面

调用链：[代码] `generate()`（`story-service.ts:116-157`）立即返回 `generationId`，文本/插图任务在后台跑（`runTextStage` 223-288、`launchScenes` 376-384、`settleSession` 386-447），渲染层只靠事件驱动（`types.ts:92-110`）。

### 3.1 会话开始前（停在输入页，出 `startError` 横幅，不进「正在创作」）

| # | 触发点 | 错误码 / 文案 | 典型耗时 | 卡住? |
|---|---|---|---|---|
| S0a | `normalizeGenerateInput`（`session.ts:144-187`） | `E_INVALID_INPUT`，中文具体校验文案 | ms | 否 |
| S0b | `snapshotConfig` 缺项（`story-service.ts:159-194`） | `E_CONFIG_MISSING`「请先完成文本接口与图像密钥设置」+ `missing` 清单 | ms（含一次 settings 读库） | 否 |
| S0c | 已有会话（`story-service.ts:117-119`） | `E_BUSY`「已有生成会话，请先取消或等待完成」 | ms | 否（但见 §6 死锁风险） |
| S0d | `loadRecent` 读库失败（`story-service.ts:196-202`，仓储映射 `E_DB`，见 `story-repository.ts:276-288,27-34`） | `E_DB`「故事库读取失败」 | ms | 否 |

### 3.2 文本阶段（`generating` / `rewriting`）

| # | 触发点 | 错误码 / 文案 | 典型耗时 | 卡住? |
|---|---|---|---|---|
| S1 | **单次调用 120s 定时器**（`text-client.ts:7,66-73`）→ `normalizeFailure`（135-149） | `E_TEXT_API`「网络错误」，`details.reason=timeout` | **120s 整** | **是（本样本全部失败都走这里）** |
| S2 | 网络层异常（DNS/连接重置），同上映射 | `E_TEXT_API`「网络错误」，`reason=network` | 通常 <1s；极端被 120s 兜住 | 否（边界与 S1 重合） |
| S3 | HTTP 非 2xx（`text-client.ts:87-90,174-190`） | 401/403「鉴权失败」；429「请求过多」；5xx「服务错误」；其他「请求失败（HTTP n）：<脱敏摘要>」 | 通常 <1–3s | 否 |
| S4 | 响应非 JSON / 无 content（`text-client.ts:210-224`） | `E_TEXT_API`「文本接口响应格式异常」/「文本接口未返回内容」 | 收到响应后 ms | 否（但若对方流式慢，仍被 120s 兜住） |
| S5 | **校验不过 → `rewriting` 第二次调用再超时**（`story-service.ts:251-264`） | 同 S1 | **最长 240s**（2×120s） | **是（未在日志出现）** |
| S6 | 第二次校验仍不过（`story-service.ts:277-284`） | `E_VALIDATION_FAILED`「故事未通过校验」；`stage=validation` | 120s 或 240s（全程等文本） | **是（耗时来自 S1/S5，不是校验本身）** |
| S7 | `enterIllustrating` 内再次 `parseStoryJson` 失败（`story-service.ts:352-363`） | `E_VALIDATION_FAILED` | ms | 否，且**实际不可达**：`validateStory` 已用同一解析器判定通过（`validate-story.ts:56-60`），同一字符串不会二次失败 |

补充：本地硬校验本身是同步纯函数，实测 `validating→rewriting/illustrating` 只隔 **1–4ms**（[实测] `story.phase` 相邻时间戳；[代码] `validate-story.ts:56-87`）。所以「正在自检…」几乎看不到；`rewriting` 只在硬校验不过时出现，本样本 0 次。

### 3.3 插图阶段（`illustrating`，2–4 场景并行）

| # | 触发点 | 错误码 / 文案 | 典型耗时 | 卡住? |
|---|---|---|---|---|
| S8 | 提交任务 `fetchOnce` 超时（`image-client.ts:81-100`） | `E_ILLUSTRATION_FAILED`「提交图像任务超时，结果不确定，请手动重试」 | 120s；429 退避时最坏 120+1+120+2+120 ≈ **363s** | **是** |
| S9 | 提交返回非 2xx / 缺 `task_id`（`image-client.ts:114-122,554-566`） | 「鉴权失败，请检查图像接口密钥」/「请求过多」/「图像服务错误」/「图像任务提交响应缺少任务 ID：<脱敏摘要>」 | 通常 <1s | 否 |
| S10 | 轮询预算耗尽（`image-client.ts:175-181,213-216`） | 「图像生成超时，请稍后重试」 | 提交成功后 **120s** | **是** |
| S11 | 任务 FAILED/CANCELED（`image-client.ts:203-209`） | 「图像生成失败/已取消：<脱敏 code：message>」 | 取决于服务端，≤120s | 半（等到状态变化为止） |
| S12 | 下载失败（`image-client.ts:221-270`） | 「图片下载失败，请重试」/「图片下载失败（HTTP n）」 | 2 次 × 120s = **最长 240s** | **是** |
| S13 | 临时图写盘失败（`illustration-store.ts:163-173`） | `E_INTERNAL`「插图写入失败」 | ms | 否 |
| S14 | 全部场景失败 → `ready=0`（`story-service.ts:394-401`） | `E_ILLUSTRATION_FAILED`「没有可用的插图，故事未保存」 | 等于最慢场景 | 取决于最慢场景 |
| S15 | 入库：`promote`/`insertStory`（`save-story.ts:49-52,102-114`；`illustration-store.ts:182-219`；`story-repository.ts:219-225`） | `E_INTERNAL`「插图保存失败」/ `E_DB`「故事库写入失败」 | 实测 **2–3ms** | 否（无网络、本地事务） |

关键结构性事实：

- **[代码]** 单场景失败**不自动重试**，只置 `failed` + `message`（`illustration-runner.ts:116-130`）；只有 429 提交/查询有 1s、2s 两次退避（`image-client.ts:20-21,106-113,154-161`）。
- **[代码]** 整个流程**没有全局超时/看门狗**：`generate` 立即返回，之后无任何总时限（`story-service.ts:154-156`；全仓 `TIMEOUT` 仅文本/图像/退出三处，见 `text-client.ts:7`、`image-client.ts:15`、`assembly.ts:131`）。
- **[代码]** `settleSession` 要求**全部场景已决**才结算（`story-service.ts:390-392`），因此最慢的一张决定整篇何时 done/failed。
- **[代码]** 插图失败不会丢文本：会话保留 `raw`，`retryGeneration(stage=illustration)` 只重跑无图场景（`story-service.ts:470-482`）；`retryIllustration` 优先复用本场景签名 URL 重下载，仅 401/403/404/410 才重新提交（`image-client.ts:287-311,452-463`），避免重复计费。

---

## 4. 最长静默时长估算

「静默」= 两个渲染层可见事件之间没有任何事件。[代码] 事件只有 `state(phase)` / `illustration(场景状态)` / `done` / `failed` / `cancelled`（`types.ts:92-110`）——**没有心跳、没有耗时、没有「已请求文本接口」这类细事件**。

| 阶段 | 首个事件 | 下一个事件 | 实测静默 | 理论上限 | 依据 |
|---|---|---|---|---|---|
| 文本（单次） | `state:generating` | `failed` 或 `state:validating` | **120.0s** | 120s | `text-client.ts:7,66-73` |
| 文本（含一次自动重写） | `state:generating` | `failed` / `state:rewriting`→`illustrating` | 未观测 | **240s** | `story-service.ts:232,255-264`（两次 `callText`） |
| 自检/重写判定 | `state:validating` | `state:illustrating` / `state:rewriting` | 1–4ms | ms | [实测] 时间戳差；校验为同步纯函数 |
| 插图单场景 | `illustration:generating` | `illustration:ready` / `failed` | 8.1–8.8s | **480s**（提交 120 + 轮询 120 + 下载 2×120）；含 429 提交退避 **≈723s** | `image-client.ts:92,175,227`；[实测] 正常 ~8s |
| 插图整阶段（并行） | `state:illustrating` | `done` / `failed` | 8.1–8.8s | 同上（取最慢场景） | `story-service.ts:376-384` |
| 入库 | 最后一个 `illustration:ready` | `done` | **2–3ms** | 无上限（本地 IO/DB 阻塞，无超时） | [实测] `save-story.ts:132-137` 与 ready 事件时间差 |

**全流程理论上限**：240s（文本）+ 723s（最慢插图场景）+ 入库 ≈ **16 分钟**才落 `failed`/`done`。这是代码允许的最坏值，未在日志出现，也没有任何一层会提前中断它。

**实测分位**：成功会话端到端 86.8 / 88.0 / 94.5s；失败会话在 120.0s 结束。

[推断] 一个额外的超时叠加风险：轮询的 `deadline` 只在循环顶部检查（`image-client.ts:175-181`），而内层 `fetchTaskPayload` 的 429 重试循环（154-161）不复检 deadline，单次查询最长可按 `Math.min(timeoutMs, remaining)` 再跑 3 轮；若 429 响应本身很慢，轮询可能显著超过 120s。正常 429 是快速拒绝，概率低，仅作边界提示。

---

## 5. 各失败面对成功率的影响

### 5.1 可量化（[实测]，n=7）

| 指标 | 数值 |
|---|---|
| 会话成功率 | 3/7 = 43%（1 次为用户主动取消） |
| 文本调用失败率 | 3/9 = 33%（全部为 120s 超时） |
| 文本调用取消率 | 3/9 = 33%（用户 20–23s 内主动取消） |
| 文本调用成功率 | 3/9 = 33% |
| 成功文本耗时 | 78.2 / 79.4 / 85.7s（占 120s 预算 65–72%） |
| 失败文本耗时 | 120.005 / 120.007 / 120.005s |
| 插图失败 | 0/9 张 |

### 5.2 关键量化：120s 阈值离产出下限太近

- [代码] 硬校验要求正文 300–800 汉字（`src/core/rules/age-bands.ts:42`），8–10 岁目标 500–750（同文件 56-60）。
- [实测] 成功正文汉字数 642 / 712 / 516，耗时 85.7 / 78.2 / 79.4s → 有效产出速率 **6.5 / 9.1 / 7.5 汉字/秒**（仅计正文，不含 JSON 字段与 `self_check` 文本）。
- 由此：写满 800 字在 6.5 字/秒下需 **123s > 120s**；在 9.1 字/秒下需 88s。**120s 预算只覆盖 6.7 汉字/秒以上的速率**，而实测最低样本正好 6.5。
- [推断] 这就解释了为什么 3 次失败都恰好在 120s：不是网络抖动，是**输出长度 × 服务端速率**落在阈值附近。任何一次偏慢的生成都会撞线。

### 5.3 可排除的假设（同批日志）

- [实测] 「测试连接」全部成功且很快：`settings.testText` 7 次 `ok:true`，590–2652ms；`settings.testImage` 2 次 `ok:true`，3580/6617ms。
- [代码] 测试连接只发固定短提示「请只回复：ok」、不加载创作宪法（`src/core/settings/settings-service.ts:31-32,258`）→ **测试连接通过不能预测故事调用会不会超时**，这是设置页容易误导用户的地方。
- [实测] 主机名始终为 `token-plan.cn-beijing.maas.aliyuncs.com`（同一网关，仅主机名），配置未变；失败前后用户反复切换模型（qwen4-max → qwen3.8-max → deepseek-v4.1-flash-1017 → qwen4-max）并重测连接，说明用户在自救，而配置本身是通的。

### 5.4 模型相关性（样本不足，仅记录）

- 3 次 120s 超时：`qwen4-max` ×2、`qwen3.8-max` ×1。
- 3 次成功：`deepseek-v4.1-flash-1017` ×2、`qwen4-max` ×1。
- n=7 且模型与时间混杂，**不能**得出「哪个模型更快」的结论；08 的边界也已限定不换服务商/模型，这里只作为「用户可在设置里换模型」的事实记录。

### 5.5 无法量化

- 插图提交/轮询/下载超时、429、HTTP 错误、JSON 解析失败、二次校验失败、入库失败：本样本 **0 次**，无法给出频率。仅能说「在本机这一天未发生」。
- 质量闸门硬校验失败率：0 次；但 [实测] 3/3 成功会话都至少触发一条**软**提示（`ONE_LINER_LENGTH` / `SEED_SCENE_MISSING` / `SEED_CHARACTER_MISSING` / `SEED_OBJECT_MISSING`），说明种子约束的执行偏松。若 08 讨论把软提示升级为硬校验，需预期成功率明显下降。

---

## 6. 对 07（创作进度与失败体验）的输入

1. **唯一的真实长等待是「一次文本调用」**：实测 78–120s，且期间**零事件**。进度粒度若只加在阶段上（四阶段），对「正在创作…」这一段毫无改善；至少需要「已等待 N 秒 + 当前在等文本接口」这类本地计时（无需新增服务端事件）。
2. **`validating`/`rewriting` 是不可见状态**：实测 1–4ms；文案保留无害，但不能指望它承担进度职责。
3. **失败屏必须能区分「超时」与「网络/鉴权/限流」**：当前超时文案是「网络错误」（`text-client.ts:143`），`details.reason` 已有值但 UI 未使用（`studio-state.ts:127-146` 只解析 `missing`）。这是 07 可以直接消费的既有字段。
4. **`failed` 事件不含耗时、不含 attempt**（`types.ts:103-109`）：要显示「已耗时」只能渲染层自己计时，或扩字段；`story.phase` 的 `elapsedMs` 是**会话起点**计时（`story-service.ts:607-615`），重试后会变成 91.8min 这种数字，不能直接展示。
5. **插图阶段的静默上限远大于文本**（单张 8–12 分钟），但已有每场景槽位（`Studio.tsx:907-930`）。槽位只有 `pending/generating/ready/failed/skipped` + `attempt`，没有「已等 N 秒」「第几次轮询」。
6. **次要死锁风险（[代码] 推断，未在日志复现）**：失败会话不释放 `currentSession`（`story-service.ts:117-119` 的 `E_BUSY`），而渲染层在窗口关闭/重载后会丢掉 `activeRef`（`Studio.tsx:176-186` 直接丢弃非当前会话事件），`cancelGeneration` 又必须由渲染层提供 `generationId`（`story-service.ts:550-557`）。macOS 下关窗不退进程（`index.ts:247-251`），`activate` 会重建窗口（`index.ts:234-238`）——此时用户再点「创作」只会看到「已有生成会话，请先取消或等待完成」，且**找不到可取消的入口**，只能重启应用。07 若做「心跳/不确定进度态」，建议同时考虑「已知有会话但无句柄」的恢复入口。

---

## 7. 对 08（生成成功率）的输入

1. **第一优先级是文本 120s 阈值**：这是本样本 100% 的失败来源（3/3），且成功耗时已达预算的 65–72%；按 800 字上限与 6.5 字/秒的最慢观测，阈值存在**结构性不足**（§5.2）。可讨论的杠杆：提高超时、把「输出长度」与「超时」解耦、或对超时做一次有预算上限的自动重试（当前明确「不做自动重试」，`spec §5.1`、`S6`）。
2. **自动重试要区分「未计费失败」与「可能已计费」**：文本超时属于「请求已发出、结果未知」，重试可能重复计费；而 429/连接前失败是安全的。08 需要就这一点单独拍板（现有防重复计费原则只覆盖图像 `retryKey`）。
3. **质量闸门二次校验**：本样本 0 次硬校验失败、0 次重写；但软提示 3/3 命中种子缺项。要评估「二次校验仍失败」的概率，现有日志**不够**——`story.failed` 只记 `code`，不记 `issues`（`story-service.ts:655-659`），硬校验的 issue 码从未落盘。若 08 要用数据决策，需先补日志。
4. **图像阶段**：本样本 0 失败、单张 8.1–8.8s、入库 2–3ms，说明图像不是当前瓶颈；但结构性最坏值（提交 363s / 轮询 120s / 下载 240s）远大于实测，08 若要加自动重试，必须保持「按场景 `retryKey` 隔离、core 不回退重提」（`image-client.ts:287-311`、`illustration-runner.ts:143-153`）。

---

## 8. 未证实与局限

- **日志缺口**（会直接限制 08 的量化）：
  - `story.failed` 只有 `stage + code`，无 `message`、无 `details`、无 `issues`（`story-service.ts:655-659`）→ 无法区分超时/网络，也无法统计硬校验哪条规则最常失败。
  - `story.illustration.failed` 只有 `generationId/sceneIndex/attempt/elapsedMs`，无错误码、无 message（`illustration-runner.ts:124-129`）→ 任何插图失败在文件日志里都不可归因（只存在于 IPC 事件、不落盘）。
  - `ai.text.failed` 不记 `details.reason`（`text-client.ts:105-110`）→ 「超时」只能靠 durationMs 精确等于 120000 反推。
- **样本**：7 个会话、9 次文本调用、单机单日、全部 `surprise/8-10`；无 `inspiration`、无 `6-7`、无重写、无插图失败。所有比例外推都有风险。
- **无法验证**：本次取证未发起任何真实 AI 调用，因此 120s 是「实测到的本地定时器行为」，不是对服务端真实延迟分布的测量；服务端为何在 08:42、10:15、19:25 三个时刻超时（变慢还是挂起），日志无法回答（无响应头、无 provider 侧耗时）。
- **日志中的 `elapsedMs` 语义**易误读（会话起点计时），本报告未用它作为单次尝试耗时。

---

## 附录 A：脱敏时间线（关键行，已去掉完整 URL/凭据，仅保留主机名与错误类型）

```
2026-12-03T08:36:50.161Z info  app.start            {version:"1.0.0", dev:false}
2026-12-03T08:42:48.653Z info  ai.text.completed    {model:"qwen4-max", status:200, durationMs:1770}
2026-12-03T08:42:48.654Z info  settings.testText    {ok:true, durationMs:1771, host:"token-plan.cn-beijing.maas.aliyuncs.com"}
2026-12-03T08:42:59.475Z info  story.generate.start {mode:"surprise", ageBand:"8-10"}
2026-12-03T08:44:59.483Z warn  ai.text.failed       {model:"qwen4-max", code:"E_TEXT_API", durationMs:120005}
2026-12-03T08:44:59.483Z error story.failed         {stage:"text", code:"E_TEXT_API"}
2026-12-03T10:14:46.122Z info  story.text.started   {attempt:2}            ← 91.8 分钟后手动重试
2026-12-03T10:15:08.863Z warn  ai.text.failed       {code:"E_CANCELLED", durationMs:22741}
2026-12-03T10:15:08.866Z info  story.cancelled
2026-12-03T10:15:19.848Z info  settings.testText    {ok:true, durationMs:1779}
2026-12-03T10:15:43.311Z info  settings.testText    {ok:true, durationMs:2652}   ← 换模型 qwen3.8-max
2026-12-03T10:15:52.734Z info  story.text.started   {attempt:1}
2026-12-03T10:17:52.741Z warn  ai.text.failed       {model:"qwen3.8-max", code:"E_TEXT_API", durationMs:120007}
2026-12-03T10:17:52.742Z error story.failed         {stage:"text", code:"E_TEXT_API"}
2026-12-03T17:15:25.674Z warn  ai.text.failed       {model:"qwen3.8-max", code:"E_CANCELLED", durationMs:19698}
2026-12-03T17:15:32.255Z info  settings.testText    {ok:true, durationMs:591}    ← 再换模型 deepseek
2026-12-03T17:16:09.312Z warn  ai.text.failed       {model:"deepseek-v4.1-flash-1017", code:"E_CANCELLED", durationMs:21081}
2026-12-03T17:16:26.238Z info  settings.testImage   {ok:true, durationMs:6617}
2026-12-03T17:18:10.994Z info  story.text.completed {attempt:1, elapsedMs:78222}
2026-12-03T17:18:19.573Z info  story.illustration.ready {sceneIndex:1, elapsedMs:8572}
2026-12-03T17:18:19.576Z info  story.saved          {illustrations:3, wordCount:712}   ← ready→saved 3ms
2026-12-03T19:25:57.987Z info  story.text.started   {attempt:1}
2026-12-03T19:27:57.992Z warn  ai.text.failed       {model:"qwen4-max", code:"E_TEXT_API", durationMs:120005}
2026-12-03T19:27:57.994Z error story.failed         {stage:"text", code:"E_TEXT_API"}
```

无 `story.illustration.failed`、无 `image.*` 失败、无 `authorization`/`bearer`/`api key`/完整 Base URL 字段；`logger` 在写入前对敏感键名与 `enc:v1:`/`bearer` 值做替换（`src/core/logging/logger.ts:29-30,41-64`）。

---

## 附录 B：票面行号核对（只做事实校正，不改票）

- 01 票 Context 引用的行号全部核对无误：`story-service.ts:116-157`、`223-288`、`352-374`、`376-384`、`386-447`、`645-667`；`text-client.ts:7,135-149`；`image-client.ts:14-21,174-218,227-269`；`illustration-runner.ts:78-131`、`15-17,144`；`image-client.ts:64-70,287-311,452-464`；`types.ts:92-110`；`studio-state.ts:148-164`；`index.ts:52,56`。
- 08 票 Context 有两处路径偏差，供成稿时修正：
  - `src/main/ai/illustration-runner.ts:78-131` → 实际在 `src/core/story-service/illustration-runner.ts:78-131`。
  - `src/core/story-service/retry.ts:26-39` → 实际在 `src/core/prompt/retry.ts:26-39`（`renderRetryBlock`，原文摘要截断 500 字，`RAW_OUTPUT_EXCERPT_LIMIT`）。