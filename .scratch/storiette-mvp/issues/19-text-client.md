# 19 文本客户端（OpenAI 兼容）

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11
Spec: [spec.md](../spec.md) §5.1
Phase: P2 适配器

## 目标

实现真实的 OpenAI 兼容文本 HTTP 客户端，作为 `story-service` 的注入依赖。客户端只负责请求/响应/错误映射与取消，不做提示词、校验、重写或写库。

## 范围

**做**

- `src/main/ai/text-client.ts`，实现 11 号契约的 `TextClient`。
- Base URL 归一化：
  - 去除末尾 `/`；
  - 已以 `/chat/completions` 结尾则不再拼接；
  - 否则拼接 `/chat/completions`；
  - 仅接受 `http` / `https`；非法返回 `E_INVALID_INPUT`。
- 请求头：`Content-Type: application/json`、`Authorization: Bearer <key>`。
- 请求体**只含** `model` 与 `messages`；不得发送 `response_format`、`seed`、`temperature`、`max_tokens`、`stream` 或任何可选参数。
- 响应读取 `choices[0].message.content`；缺失/空 → `E_TEXT_API`。
- 超时 120 秒；支持外部 `AbortSignal`；取消时中止请求。
- 不做自动重试。
- 错误映射（`E_TEXT_API`，消息中文、脱敏）：
  - 网络/超时 →「网络错误」；
  - 401/403 →「鉴权失败」；
  - 429 →「请求过多」；
  - 5xx →「服务错误」；
  - 其他 → 带状态码与提供方错误摘要。
- 消息与日志不含密钥、`Authorization`、完整请求体、完整响应体。
- 测试：本地 Node `http` stub 服务器，不使用真实网络。

**不做**

- 不拼提示词（13 号票）、不解析 JSON/校验（14 号票）、不重写（23 号票）。
- 不实现「测试连接」的业务判断（21 号 SettingsService）；本票只提供可注入的 `complete`。
- 不写设置、不建会话、不写库。
- 不用 `node-fetch` / axios；用运行时全局 `fetch`（DT 记录于本票）。

## 本票决定（推荐方案）

1. **用全局 `fetch`**：Node 24/Electron 运行时自带，减少依赖；超时用 `AbortController` + `setTimeout`，取消用外部 signal 联合。
2. **Base URL 归一化是纯函数**：单独导出 `normalizeBaseUrl` 便于测试；客户端构造时调用。
3. **错误消息脱敏**：提供方摘要截断到 200 字符；不把响应 JSON 整体塞进 `details`。
4. **`complete` 接口**：

```ts
interface TextCompletionRequest {
  baseUrl: string
  apiKey: string
  model: string
  messages: Array<{ role: 'system' | 'user'; content: string }>
  signal?: AbortSignal
}

interface TextClient {
  complete(req: TextCompletionRequest): Promise<string>
  // 测试连接复用 complete；固定短提示由 SettingsService 构造
}
```

5. **不把 key 存进客户端实例**：每次请求由调用方传入，避免长生命周期泄露；客户端可持有 logger。

## 实施要点

- URL 拼接用 `new URL` 或字符串规范化；不要产生 `//chat/completions`。示例：
  - `https://api.example.com/v1` → `https://api.example.com/v1/chat/completions`；
  - `https://api.example.com/v1/` → 同上；
  - `https://api.example.com/v1/chat/completions` → 原样；
  - `ftp://...` → `E_INVALID_INPUT`。
- 超时与外部取消：用 `AbortSignal.any([external, timeout])`（若运行时支持）或手动监听；清理 timer 防止泄漏。
- 错误响应：先读 `response.status`，再尽力读 body 文本；摘要前脱敏（不打印请求头）。
- stub 测试要断言：
  - 收到的方法/路径/头/体；
  - 体只有两个键；
  - 401/403/429/500 的文案；
  - 超时（stub 延迟）与外部 abort；
  - 响应缺 `choices[0].message.content` 的错误；
  - 密钥不出现在错误 `message`/`details`/logger 调用中。
- 不做重试；429 也直接抛，由 23 决定失败态。

## 验收标准

- [ ] URL 归一化四种边界用例通过；非 http/https 返回 `E_INVALID_INPUT`。
- [ ] 请求体恰为 `{ model, messages }`；测试断言没有 `response_format` / `seed` / `temperature` / `max_tokens` / `stream`。
- [ ] 请求头含 Bearer；stub 能收到正确值；日志/错误不含该值。
- [ ] 正常响应返回 `choices[0].message.content`；缺失/空返回 `E_TEXT_API`。
- [ ] 401/403、429、5xx、网络错误、超时分别映射为规定中文消息；状态码/提供方摘要保留在脱敏 `details`。
- [ ] 外部 `AbortSignal` 取消后请求中止，返回可识别的取消错误，且不继续读响应。
- [ ] 120 秒超时逻辑存在（测试用注入的短超时或假定时器，不真等 120 秒）。
- [ ] 无自动重试：stub 计数断言失败只调用一次。
- [ ] 测试只用本地 stub；无真实外网请求。

## 测试映射

- spec 覆盖 F 的文本测试底层；§5.1 全部请求/错误契约。
- 23 号票依赖本票返回的纯文本内容做 JSON 解析。

## 工件引用

- [spec.md](../spec.md) §5.1
- [08 数据模型与 IPC](../issues/08-data-model-ipc.md) D9（测试连接语义，业务在 21）

## 风险

- 全局 `fetch` 在 Electron 主进程的可用性需在 11 的 Electron 45.5.0 上实测；若不可用，停下报告，不得引入未登记 HTTP 库。
- 超时与取消的组合容易泄漏 timer；测试要覆盖正常完成、超时、外部取消三条路径。
- Base URL 用户可能填到 `/v1/chat/completions` 或带查询串；查询串不支持，非法或归一化时去掉需在实现中明确并测试。

## Comments

- Date: 2026-12-03
- Merge: `8e24df0`
- 验证：URL 归一化四边界、请求体仅 `model`/`messages`、401/403/429/5xx/网络/超时/取消映射、无自动重试、密钥零泄露；36 用例。
- 说明：查询串/锚点按实现拒绝（`E_INVALID_INPUT`）并注释；Electron 主进程全局 `fetch` 由最终 E2E 路径 2/9 在真实 Electron 内实测可用。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
