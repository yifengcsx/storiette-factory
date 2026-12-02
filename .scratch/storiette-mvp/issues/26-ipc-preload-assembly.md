# 26 主进程装配、IPC 与 preload 白名单桥

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 17、18、21、22、23、24、25
Spec: [spec.md](../spec.md) §6.1–6.4、§7.6
Phase: P3 装配

## 目标

把所有真实实现装配成应用：数据库、仓储、存储、客户端、服务、协议、打印 runner；注册 15 个 invoke + 1 个单向事件；preload 只暴露白名单 `window.storiette`；主进程校验一切入参并把错误安全序列化到渲染层。

## 范围

**做**

- `src/main/index.ts` 装配根：
  - 打开 DB（17）；失败显示阻塞错误对话框并退出，不自动重建/清空/换库（S15）。
  - 创建 SettingsStore、StoryRepository、IllustrationStore、TextClient、ImageClient、SecretCipher、SettingsService、LibraryArchive、StoryService、PrintRunner。
  - 注册图片协议（25）与 CSP；顺序满足 ready 前 privileged 注册。
  - 窗口显示后后台调度启动清扫（18），失败只记日志。
  - 应用退出/`before-quit`：若存在非终态会话，调用 `cancelGeneration` 并等待清理（不阻塞太久）；不在退出时写库。
  - 测试钩子（仅 `STORIETTE_E2E=1`）：
    - `STORIETTE_USER_DATA_DIR`：在 app ready 前 `app.setPath('userData', ...)`；
    - `STORIETTE_IMAGE_BASE_URL`：传给 ImageClient 构造；其他情况用官方默认。
  - 单实例锁与窗口行为已在 11；本票不重写。
- `src/main/ipc/`：
  - `channels.ts`：从 11 的常量映射 15 个 handler。
  - `validators.ts`：手写入参校验（DT06）：
    - `story:generate`：`GenerateInput` 形状、ageBand 枚举、mode 枚举、inspiration trim 1–100（灵感模式）、regenerate 布尔；未知键拒绝。
    - `story:retry-generation` / `cancel-generation`：generationId 非空字符串。
    - `story:retry-illustration` / `skip-illustration`：generationId + sceneIndex 非负整数。
    - `story:list`：`{ tag?: string }`；tag 非空字符串（若传）。
    - `story:load` / `build-print-document`：storyId 非空；includePinyin 布尔。
    - `library:export` / `library:import`：无入参（忽略/拒绝额外字段）。
    - `print:run`：mode `'system'|'pdf'`；pdf 时 `suggestedFileName` 可选字符串；system 时忽略/拒绝文件名。
    - `settings:update`：`SettingsPatch` 已知键、类型、枚举；密钥 string|null；未知键拒绝。
    - `settings:test-text`：草稿对象；可选字段类型。
    - `settings:test-image`：apiKey 可选字符串；`acknowledgeCost === true` 必须。
  - 错误序列化：`E_*` + 中文 message + 可选 details；不传堆栈；未预期异常 → `E_INTERNAL`，日志记详细，渲染层只拿通用消息。
  - 事件转发：`StoryService.subscribe` → `webContents.send('story:generation-event', event)`；窗口销毁时退订。
- `library:export` / `library:import` handler：
  - 只在 main 弹保存/打开框；渲染进程不能传路径。
  - 取消 → `{status:'cancelled'}`，不是错误。
  - 导出调用 22 + 24? 不，导出只 22；导入调用 22；结果透传。
- `print:run` handler：
  - 调用 24 的 `PrintRunner`；PDF 模式由 renderer 传入 `suggestedFileName`（默认「小故事工坊-<标题>.pdf」），main 校验并清洗；缺省时 main 用「小故事工坊-故事.pdf」。
  - 取消 → `cancelled`；失败 → `E_PRINT_IO`。
- preload：
  - `contextBridge.exposeInMainWorld('storiette', { ...15 methods, onGenerationEvent })`。
  - 方法名与 11 的 `window.storiette` 类型一致；每个方法 `ipcRenderer.invoke` 对应通道，返回 `IpcResult<T>`。
  - `onGenerationEvent(cb)` 返回退订函数；不暴露 `ipcRenderer`、不暴露任意通道。
- 安全：
  - 主进程校验所有入参；不信任渲染层。
  - 不向渲染层发送密钥、密文、内部绝对路径、堆栈。
  - 日志脱敏；导出路径可回传展示，内部路径不暴露。
- 测试：
  - 每个 channel 的合法/非法入参单元测试（validator）。
  - 错误序列化测试（无 stack、无密钥）。
  - 事件转发测试（fake service）。
  - E2E 启动检查在 31；本票至少有一个 Electron 冒烟：窗口启动、preload API 形状、DB 失败退出路径可用测试桩。

**不做**

- 不实现业务逻辑（17–24）。
- 不实现 UI（27–30）。
- 不做真实 AI 调用。
- 不新增通道或业务分支；测试钩子仅限 DT08 登记的两个 env。

## 本票决定（推荐方案）

1. **handler 薄层**：只做校验 → 调 service → 映射错误；不在 handler 里写业务状态。
2. **校验器集中在 `src/main/ipc/validators.ts`**：可单测；未知键拒绝；中文错误。
3. **`settings:update` 返回最新 SettingsView**；其他写入类返回 `void`。
4. **事件只发给主窗口**；窗口不存在时退订；不做多窗口广播。
5. **DB 失败退出**：`dialog.showErrorBox` + `app.exit(1)`；不自动重建；测试用可注入 `dialog`/`app` 桩。
6. **退出取消**：`before-quit` 调用取消，不等待超过一个短超时；临时目录由 18 删除；崩溃由启动清扫兜底。
7. **E2E 钩子不构成业务分支**：仅测试 env，生产默认路径不变；文档写入 17/31。
8. **print:run 的 PDF 文件名**：renderer 传 `suggestedFileName`（来自标题），main 清洗非法字符并用保存框；不传则 main 用「小故事工坊-故事.pdf」。

## 实施要点

- 装配顺序建议：logger → DB → stores/repos → cipher → clients → services → archive → print runner → protocol → IPC → window。
- `StoryService.subscribe` 在窗口创建后注册；`webContents` 销毁时退订。
- IPC handler 统一包装（线格式 `IpcResult<T>`）：

```ts
ipcMain.handle(channel, async (_event, payload): Promise<IpcResult<unknown>> => {
  try {
    const input = validate(channel, payload)
    return { ok: true, data: await handler(input) }
  } catch (err) {
    const e = toServiceError(err)
    logger.warn('ipc.error', { channel, code: e.code })
    return { ok: false, error: serializeServiceError(e) }
  }
})
```

- preload 原样返回 `IpcResult`，不自行 throw 带自定义字段的 Error；renderer 用 11 的 `call()` helper 解包。这样 `code/details` 不会在 contextBridge 序列化中丢失。
- 密钥永不进日志：`settings:update` 日志只记键名，不记值。
- 对话框：
  - 导出：`dialog.showSaveDialog({ defaultPath: 'storiette-library-YYYYMMDD.zip', filters:[{name:'ZIP', extensions:['zip']}] })`；
  - 导入：`dialog.showOpenDialog({ properties:['openFile'], filters... })`；
  - PDF：`dialog.showSaveDialog({ defaultPath: suggestedFileName, filters:[{name:'PDF', extensions:['pdf']}] })`。
- 取消判断：`canceled === true` 或 `filePath` 空。
- `STORIETTE_USER_DATA_DIR` 必须在 `app.whenReady` 之前设置；实现位置在 main 文件顶部，且只在 `STORIETTE_E2E === '1'` 时读取。
- `STORIETTE_IMAGE_BASE_URL` 只传给 ImageClient；不写入设置、不暴露 UI。

## 验收标准

- [ ] 15 个 invoke 通道 + 1 个 `story:generation-event` 单向事件全部注册；preload 恰好暴露 15 个方法 + `onGenerationEvent`，方法返回 `IpcResult<T>`。
- [ ] 每个通道合法入参可调用；非法类型/长度/枚举/未知键返回 `{ ok:false, error }`，不抛未处理异常、不传堆栈；`code/details` 保留。
- [ ] `settings:update` 密钥值不出现在日志、错误、事件；未知键拒绝。
- [ ] `library:export/import` 只在 main 弹框；取消返回 `cancelled`；结果形状正确；渲染层不能传路径。
- [ ] `print:run` system/pdf 校验正确；PDF 取消不写文件；失败 `E_PRINT_IO`；建议名清洗。
- [ ] `story:generation-event` 转发到主窗口；窗口销毁后不再发；无多窗口广播。
- [ ] DB 打开/迁移失败显示阻塞错误并退出，不自动重建/清空/换库。
- [ ] 窗口显示后调度启动清扫；清扫失败不阻塞首屏。
- [ ] `before-quit` 取消非终态会话；临时目录清理；不写故事行。
- [ ] 生产默认路径不读取 `STORIETTE_USER_DATA_DIR` / `STORIETTE_IMAGE_BASE_URL`；仅 `STORIETTE_E2E=1` 生效。
- [ ] 渲染进程拿不到密钥、密文、绝对路径、堆栈；`window.storiette` 之外没有 `ipcRenderer`。
- [ ] Electron 冒烟：启动、preload 形状、IPC 错误序列化、DB 失败退出路径。

## 测试映射

- spec 覆盖 I 的 IPC/安全/单实例/退出/清扫接线；§6.2 通道表；§6.3 错误模型；§6.4 安全基线。
- 31/32 的 E2E 覆盖真实 UI 调用。

## 工件引用

- [spec.md](../spec.md) §6.1–6.4、§7.6
- [08 数据模型与 IPC](../issues/08-data-model-ipc.md) D10–D12
- [ADR-0002](../../../docs/adr/0002-api-keys-encrypted-write-only.md)

## 风险

- 错误返回形状若 preload 与 renderer 约定不一致，会导致所有 UI 错误处理失效；本票必须先定一个形状并写测试。
- `before-quit` 中等待异步取消容易卡退出；设置短超时并记录。
- 测试 env 钩子若泄漏到生产会造成路径/服务覆盖；只在 `STORIETTE_E2E === '1'` 时读取，并有测试证明生产默认。
- DB 失败对话框在无窗口时调用 `showErrorBox`；测试需桩，不要真弹窗。

## Comments

- Date: 2026-12-03
- Merge: `a84bac6`（含 PM 收尾提交 `a1c8fe3`）
- 验证：`scripts/assembly-smoke/report.md`：preload 恰 15 方法 + onGenerationEvent、无 ipcRenderer/require/process、IPC 错误序列化无 stack、DB 失败退出码 1 且原库保留；validators/通道/事件转发单测。
- 说明：实现者撞回合上限；PM 在 worktree 完成收尾：`openDatabaseOrExit` 接入有序迁移（此前装配遗漏迁移执行）+ 迁移失败测试 + 可重复冒烟脚本/报告；最终 E2E 全链路复核。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
