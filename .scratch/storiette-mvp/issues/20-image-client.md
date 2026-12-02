# 20 图像客户端（百炼 DashScope）

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11
Spec: [spec.md](../spec.md) §5.2
Phase: P2 适配器

## 目标

实现阿里百炼 DashScope 图像客户端：提交异步任务、轮询、下载原始字节、错误映射与取消。它是 `StoryService` 插图阶段的唯一出网适配器；不写库、不持久化 URL。

## 范围

**做**

- `src/main/ai/image-client.ts`，实现 11 号契约的 `ImageClient`。
- 模型固定 `wan2.7-image`；Base URL 默认 `https://dashscope.aliyuncs.com/api/v1`，构造可注入（DT08）；设置页不暴露。
- 提交：`POST /services/aigc/image-generation/generation`；头 `Authorization: Bearer <key>`、`Content-Type: application/json`、`X-DashScope-Async: enable`。
- 请求体固定：

```json
{
  "model": "wan2.7-image",
  "input": { "messages": [ { "role": "user", "content": [ { "text": "<PROMPT>" } ] } ] },
  "parameters": { "size": "2048*1536", "n": 1, "watermark": false, "thinking_mode": false }
}
```

- 不发送 `seed`；不使用反向提示词；v1 不接参考图。
- 固定风格模板由调用方拼入 prompt；客户端不拼创作提示词：

```text
儿童绘本水彩插画，水彩纸纹理与湿画法晕染，{visual_anchor}，{scene.description}，中景，柔和自然光，低饱和暖色调，大量留白，画面干净，无文字，无水印
```

- 响应解析：提交读 `output.task_id`；轮询 `GET /tasks/{task_id}`；`output.task_status` 为 `PENDING` / `RUNNING` / `SUCCEEDED` / `FAILED` / `CANCELED`；成功图片 URL 在 **`output.choices[0].message.content[0].image`**。
- 轮询间隔 3 秒；单张超时 120 秒；注入 `sleep(ms, signal)` 供测试（DT08）。
- 429 最多退避重试 2 次（约 1s、2s）；其他错误不自动重试；提交结果不确定（超时等）不自动重发。
- 下载失败在同一尝试内重试 1 次；保留已成功任务的 URL（内存），手动重试先试重新下载，URL 失效才重新提交（接口需支持「按上次 URL 重试下载」；若无法区分，至少允许调用方传入上次 URL）。
- 保存原始响应字节，不转码、不压缩；扩展名按响应 MIME：
  - `image/png` → `.png`
  - `image/jpeg` → `.jpg`
  - `image/webp` → `.webp`
  - 未知/缺省 → `.png`
- 取消：外部 `AbortSignal` 中止提交、轮询与下载。
- 「测试连接」：`testImage({ apiKey, acknowledgeCost, signal? })`；缺 `acknowledgeCost` 返回 `E_INVALID_INPUT`；用固定提示词真实生成 **1 张 768×768** 小图，只验证提交与任务成功，不下载、不入库、不落盘。
- 测试：本地 Node `http` stub 服务器；覆盖请求形状、轮询、超时、429、下载重试、MIME、取消、错误状态。

**不做**

- 不编排多张并行、重试/跳过、入库（23 号票）。
- 不写设置、不保存密钥。
- 不把 URL 持久化；URL 约 24 小时失效，必须即取即存（03/05）。
- 不实现参考图/seed。
- 不压缩/转码图片。

## 本票决定（推荐方案）

1. **客户端返回字节与扩展名**：`{ bytes: Uint8Array, ext: 'png'|'jpg'|'webp', mime }`；由 23 号票交给 IllustrationStore 写临时文件。客户端不碰文件系统，保持可 fake。
2. **注入 `sleep`**：避免测试真等 3 秒；生产用 `setTimeout` 包装并支持 signal。
3. **Base URL 由 main 注入**：客户端构造参数 `baseUrl`；26 号票在 `STORIETTE_E2E=1` 时用 `STORIETTE_IMAGE_BASE_URL` 覆盖，其他情况用官方默认。
4. **单张方法**：`generateOne({ prompt, apiKey, signal? })`；并行由 23 控制（2–4 张全部并行，低于服务端 5 并发）。
5. **错误对象**：客户端层统一抛 `E_ILLUSTRATION_FAILED`，携带脱敏 code/message；23 汇总为阶段失败。
6. **URL 复用**：客户端内部保留上次成功任务 URL；对外暴露 `generateOne` 与 `retryDownload` 两个入口，满足「手动重试先下载」而不把 URL 写盘。
7. **超时口径**：单张 120 秒从提交成功后开始计时（轮询总时长）；提交请求自身另有 120 秒网络超时。测试注入更短 `timeoutMs`。

## 实施要点

- 提交请求用全局 `fetch`；轮询用循环 + `sleep(3000, signal)`；每次轮询检查 signal 与截止时间。
- 超时 120 秒从提交成功后开始计时，轮询总时长超时即失败；提交请求自身也有 120 秒网络超时。测试可注入更短 `timeoutMs`。
- 429 退避只针对提交和轮询请求；下载 429 按下载重试规则处理。
- 任务 `FAILED`/`CANCELED`、内容审核拒答、侵权拒答、参数错误 → 该张失败；`message` 含脱敏 code/message 摘要。
- 成功 URL 可能是临时签名地址；日志不记完整 URL，只记 `taskId` 与状态（签名参数可能敏感）。
- 下载响应 `content-type` 可能带 charset；取分号前 MIME。
- 下载重试 1 次：同一 URL 再请求一次；仍失败则该张失败。
- 测试 stub 流程：
  1. POST 返回 `{ output: { task_id: 't1' } }`；
  2. 前两次 GET 返回 `RUNNING`，第三次 `SUCCEEDED` + image URL；
  3. 图片端点返回小 PNG；
  4. 断言轮询次数、间隔调用参数、请求体/头。
- 测试连接：提交后轮询成功即返回 `{ ok: true, latencyMs }`；不下载；失败返回 `ok:false` + 脱敏消息（与 SettingsService 的 TestResult 对齐）。

## 验收标准

- [ ] 提交请求方法/路径/头/体逐项正确；体含 `n:1`、`size:"2048*1536"`、`watermark:false`、`thinking_mode:false`；不含 `seed`/反向提示词/参考图。
- [ ] 轮询路径与 3 秒间隔正确（用注入 sleep 断言调用参数）；成功从 `output.choices[0].message.content[0].image` 取 URL。
- [ ] 任务 `FAILED` / `CANCELED` / 审核拒绝返回失败，带脱敏摘要；不自动重试。
- [ ] 429 提交/轮询退避 2 次（1s、2s），仍失败则该张失败；其他 4xx/5xx 不自动重试。
- [ ] 提交超时/结果不确定不自动重发；交调用方手动重试。
- [ ] 下载失败同尝试内重试 1 次；成功 URL 保留在内存，`retryDownload` 可复用；URL 不写盘。
- [ ] MIME 映射 `.png/.jpg/.webp`，未知缺省 `.png`；保存字节与 stub 返回逐字节一致。
- [ ] 外部取消中止提交/轮询/下载；不继续耗时。
- [ ] `testImage` 缺 `acknowledgeCost` → `E_INVALID_INPUT`；带确认只提交 1 张 768×768，不下载、不落盘、不入库。
- [ ] 测试全部本地 stub；无真实 DashScope 请求；日志/错误不含 key 或完整签名 URL。

## 测试映射

- spec 覆盖 F 的图片测试底层；§5.2 全部请求/轮询/下载/错误契约；§5.1 测试连接形状（与 21 对齐）。
- 03/05 的响应路径、时延、429 事实。

## 工件引用

- [03 百炼图像 API 研究](../research/03-bailian-image-api.md)
- [05 真机报告](../research/05-bailian-smoke/report.md)
- [spec.md](../spec.md) §5.2

## 风险

- 异步任务 API 的字段可能随服务版本变化；以 03/05 与实现时真实响应为准，测试 stub 只证明契约，不证明线上兼容。
- 轮询 3 秒在测试中用注入 sleep；不要真的等待。
- 成功 URL 是签名地址，日志与错误详情必须脱敏。
- 提交超时后任务可能已在服务端计费；不得自动重发，手动重试前由用户确认（spec 已知限制）。

## Comments

- Date: 2026-12-03
- Merge: `f96ba0e`
- 验证：提交/轮询/下载契约、五态、429 退避、下载重试、MIME 映射、取消、testImage 确认；36 条 stub 用例。
- 说明：`retryDownload` 初版未入契约（票面已预见）；code-review 后契约新增 `retryKey` / `retryDownload`，按场景隔离 URL 且仅明确失效才重提（修复提交 `faf9429`）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
