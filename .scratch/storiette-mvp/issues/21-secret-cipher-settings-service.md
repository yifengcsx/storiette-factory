# 21 密钥保管与设置服务

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11、17、19、20
Spec: [spec.md](../spec.md) §2.4、§5.1、§5.2、§6.1
Phase: P2 适配器

## 目标

实现 API 密钥的 safeStorage 加密、只写不读、尾号提示与不可用回退，以及薄 `SettingsService`：`get / update / testText / testImage`。它不编排故事管线。

## 范围

**做**

- `src/main/security/secret-cipher.ts`，实现 11 号契约的 `SecretCipher`：
  - 加密：Electron `safeStorage.encryptString`，密文 Buffer 转 base64，值前缀 `enc:v1:`。
  - 解密：`enc:v1:` 前缀；失败（换机器/钥匙串重置）视为不可读。
  - `safeStorage.isEncryptionAvailable() === false` 时：密钥只存内存，本次会话可用，退出即失；不回退明文落盘。
  - 提供 `configured`、`hint`（尾 4 位，如 `…ab12`）、`warning`（`'unreadable'`）。
  - **读取入口必须包含内存回退**：`read(key, storedValue: string | null): { plaintext: string | null; configured: boolean; hint: string; warning?: 'unreadable' }`。先查内存 Map（safeStorage 不可用时的会话密钥），再尝试解密 `storedValue`；不能只读 SettingsStore 的密文。`SettingsService` 与 23 号 StoryService 都通过该入口取密钥。
- `src/core/settings/settings-service.ts`（core，不依赖 Electron）：
  - `get(): SettingsView`；
  - `update(patch: SettingsPatch): SettingsView`；
  - `testText(input?: TextTestInput): Promise<TestResult>`；
  - `testImage(input: { apiKey?: string; acknowledgeCost: true }): Promise<TestResult>`。
  - 依赖：`SettingsStore`、`SecretCipher`、`TextClient`、`ImageClient`、`Clock`、`Logger`。
- `SettingsView` / `SettingsPatch` 形状按 spec §6.2：
  - `text: { baseUrl, model, key: { configured, hint, warning? } }`
  - `image: { model: 'wan2.7-image', key: { configured, hint, warning? } }`
  - `reader: { fontSize, nightMode, pinyinVisible }`
  - `studio: { lastAgeBand }`
  - `secretStorage: 'available' | 'unavailable'`
- `SettingsPatch`：
  - 密钥 `string | null`；`null` 清除，省略保持，新字符串整体覆盖。
  - 只允许已知键；未知键 → `E_INVALID_INPUT`。
  - 非密钥字段做枚举/长度校验；`text.baseUrl` 可为空，非空时仅接受 `http`/`https`；`text.model` 可为空；不合法 → `E_INVALID_INPUT`。
- 测试连接语义：
  - `testText`：入参可带草稿 `{ baseUrl?, model?, apiKey? }`，缺省回退已保存值；缺项 → `E_CONFIG_MISSING`，`details.missing` 列键名；发一次最小文本调用（固定短提示），不建会话、不写库；结果不入库。
  - `testImage`：缺 `acknowledgeCost` → `E_INVALID_INPUT`；用固定提示词真实生成 1 张 768×768 小图，只验证提交与成功，不下载、不入库、不落盘；缺 key → `E_CONFIG_MISSING`。
  - 网络/服务错误不抛异常：返回 `{ ok:false, latencyMs, message }`；只有缺配置/非法入参抛错误。
- 测试：fake `SettingsStore`/`SecretCipher`/clients；真实 safeStorage 逻辑用可注入 `SafeStorageLike` 或 E2E 覆盖。

**不做**

- 不编排故事生成（23）、不写导出包（22）、不做设置页 UI（30）。
- 不把明文/密文发给渲染进程；`settings:get` 只返回 configured/hint/warning。
- 不导出密钥、不记录密钥、不在错误 message 中出现密钥。
- 不做阅读器偏好 UI（29/30 调用 `update`）。

## 本票决定（推荐方案）

1. **`SecretCipher` 接口注入**：core 的 SettingsService 不直接 `import electron`；真实 safeStorage 适配器在 main 装配（26）。
2. **内存回退**：不可用时进程内 Map 保存本次会话的明文密钥；`secretStorage:'unavailable'`；设置页常驻警告（30）。退出即失，不写盘。
3. **不可读视为未配置**：解密失败返回 `configured:false` + `warning:'unreadable'`；旧密文保留到被覆盖；不删除用户数据。
4. **尾号提示**：只在可解密时返回尾 4 位；不可读/未配置返回空字符串；提示不构成密钥泄露。
5. **测试连接不写库**：草稿值优先；结果只返回，不落设置。图片测试必须显式 `acknowledgeCost: true`。
6. **薄服务**：不做故事状态、不做配置快照；23 自己读 SettingsStore + SecretCipher 快照。

## 实施要点

- `SettingsPatch` 的密钥字段：
  - `undefined`（省略）→ 保持；
  - `null` → 删除；
  - 非空字符串 → 加密后写入；
  - 空字符串 → `E_INVALID_INPUT`（要清除请用 null）。
- `testText` 草稿合并：`baseUrl`/`model`/`apiKey` 分别回退；`details.missing` 的键名用 `text.baseUrl`、`text.model`、`text.apiKey`。
- 文本测试固定短提示，例如「请只回复：ok」；不加载创作宪法；不消耗故事会话。
- `testImage` 固定提示词（如「一只在雪地里的小松鼠，儿童绘本水彩插画」），尺寸 768×768；不下载返回的图片，避免落盘；只轮询到 `SUCCEEDED`。
- `TestResult`：`{ ok: boolean; latencyMs: number; message?: string }`；latency 用注入 Clock 计算（毫秒）。
- 日志只记 `settings.testText` / `settings.testImage` 的事件与耗时，不记 key、baseUrl 完整值（baseUrl 可记 host）。
- `SettingsView.reader` / `studio` 直接从 SettingsStore 读，应用默认值；`update` 后返回最新视图。
- safeStorage 不可用时的内存 Map 要区分两个 key；不可读的旧密文不要覆盖，除非用户新输入。`update` 在不可用时不写密文到 SettingsStore（或删除旧值），只写内存，确保 `read` 不会把旧密文误当成可用密钥。

## 验收标准

- [ ] `settings:get` 只返回 configured/hint/warning；测试断言渲染进程形状中无明文、无密文、无 `enc:v1:`。
- [ ] `settings:update`：新值覆盖、`null` 清除、省略保持；未知键 → `E_INVALID_INPUT`；空密钥 → `E_INVALID_INPUT`。
- [ ] safeStorage 可用：密文以 `enc:v1:` 落库；尾号正确；明文不落库。
- [ ] safeStorage 不可用：密钥只存内存，`secretStorage:'unavailable'`，视图带警告；重启后 configured=false（E2E 或适配器测试）。
- [ ] 解密失败：`configured:false` + `warning:'unreadable'`；不抛未处理异常；旧密文保留。
- [ ] `testText` 草稿值优先；缺项 → `E_CONFIG_MISSING`，`details.missing` 正确；不写库、不建会话；结果不入库。
- [ ] `testImage` 缺 `acknowledgeCost` → `E_INVALID_INPUT`；带确认只提交 1 张 768×768；不下载、不落盘、不入库。
- [ ] 网络/服务错误返回 `ok:false` + 脱敏消息；缺配置抛 `E_CONFIG_MISSING`。
- [ ] 日志、错误、视图零密钥；测试注入假密钥并在所有输出中 grep 零命中。
- [ ] 阅读器偏好与上次年龄带通过 `update` 写入并读回；默认值正确（m/0/1/6-7）。

## 测试映射

- spec 覆盖 F：设置视图、密钥语义、不可用/不可读、测试连接、零泄露。
- §2.4 设置键与默认值；ADR-0002。

## 工件引用

- [spec.md](../spec.md) §2.4、§5.1、§5.2、§6.2
- [ADR-0002](../../../docs/adr/0002-api-keys-encrypted-write-only.md)
- [08 数据模型与 IPC](../issues/08-data-model-ipc.md) D8–D9

## 风险

- `safeStorage` 只能在 Electron 运行；纯 Node 单测必须用 fake，不要试图在 Vitest 里加载 electron。
- 不可用回退与不可读是两种状态，不能混用一个 warning。
- `testImage` 是真实花费路径；自动化测试必须用 fake ImageClient，真实调用只在用户授权下人工执行（U4）。
- 尾号提示本身是弱信息；不要把更长片段或哈希放进 hint。

## Comments

- Date: 2026-12-03
- Merge: `bde2b6f`
- 验证：`enc:v1:` 密文 / 尾号 / 明文不落库、不可用内存回退、不可读 warning、SettingsPatch 三态与未知键、testText 草稿与 details.missing、testImage 确认、零密钥泄露；18 用例。
- 说明：safeStorage 适配器以可注入 `SafeStorageLike` 实现，纯 Node 测试不加载 electron；`get/update` 因 SettingsStore 异步而为 Promise。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
