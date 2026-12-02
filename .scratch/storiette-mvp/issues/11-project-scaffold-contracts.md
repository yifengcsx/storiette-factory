# 11 工程脚手架、core 契约与错误模型

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 无
Spec: [spec.md](../spec.md) §1、§2.1–2.4、§3.2、§6.1–6.3
Phase: P0 基础

## 目标

建立可本地构建、可运行、可测试的单窗口 Electron 应用骨架，并把跨票共享的 core 契约、错误模型、IPC 类型与端口接口一次定死。后续所有票只实现，不各自发明类型。

## 范围

**做**

- npm 工程：`package.json`、`package-lock.json`、TypeScript `strict`、Electron **45.5.0**（精确版本）、electron-vite、React、Tailwind、Prettier、Vitest。
- 四区目录：`src/main`、`src/preload`、`src/renderer`、`src/core`；`core` 不依赖 Electron / Node 文件系统。
- 主进程外壳：单实例锁、单窗口、默认 1080×720、最小 880×600、保留默认应用菜单、第二实例聚焦已有窗口。
- 安全基线：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、不启用 `remote`、不关闭 `webSecurity`；生产 CSP 默认 `self`，图片允许 `storiette-image:` 与 `data:`，开发模式按 HMR 放宽。
- 应用标识：版本 `0.1.0`，显示名「小故事工坊」；无遥测、无自动更新、无外部链接。
- `Logger` 端口与主进程实现：控制台 + `<userData>/logs/main.log`（JSON Lines，单文件 5 MB 上限，超限轮转一份），统一脱敏。
- `Clock` 端口与系统实现；ISO UTC 持久化时间、`YYYY-MM-DD` 本地显示纯函数。
- core 契约：领域类型、设置类型、生成事件、`PrintDocument`、`ServiceError`、错误码、15 个 invoke 通道 + 1 个事件通道常量、`IpcResult<T>`（`{ ok: true, data } | { ok: false, error: ServiceError }`）、`window.storiette` API 类型。
- core 端口接口：`TextClient`、`ImageClient`、`StoryRepository`、`SettingsStore`、`IllustrationStore`、`SecretCipher`、`LibraryArchive`、`Logger`、`Clock`。
- 错误辅助：`serviceError(code, message, details?)`、`toServiceError`、`serializeServiceError`（跨 IPC 不含堆栈）；渲染层 `src/renderer/src/lib/ipc.ts` 的 `call()` 解包 `IpcResult<T>`，失败抛本地 `ServiceError`。
- 测试基座：Vitest；`src/core/**/*.test.ts`；core 纯净度守卫；`npm run typecheck` / `format:check`。
- npm scripts：`dev`、`build`、`start`、`typecheck`、`test`、`format`、`format:check`；`test:e2e` 先留占位并在 31 号票替换。

**不做**

- 不实现任何故事生成、数据库、IPC handler、AI 客户端或界面功能。
- 不引入 ESLint、路由、全局状态管理、i18n、组件库（DT04）。
- 不加 LICENSE、安装包、签名、自动更新（U1/U2）。
- 不在本票安装 `better-sqlite3`；双 ABI 策略在 17 号票激活（DT05）。

## 本票决定（推荐方案）

1. **契约一次定死**：端口接口以 spec §6.1 与 §23 票的需要为准，后续实现票不得擅自改签名；确需变更先改本票并通知下游。
2. **日期格式**：core 纯函数按本机时区取年/月/日并补零，不用 `Intl` 的 locale 输出（DT12）。
3. **日志格式**：JSON Lines，字段至少 `ts`、`level`、`event`、`context`；脱敏键名含 `apiKey`、`authorization`、`Authorization`、`enc:v1:`、`bearer`，值含 `Bearer ` 的整段替换。
4. **Prettier 无 ESLint**：格式门禁是 `format:check`，语义门禁是 `tsc --noEmit` + Vitest（DT04）。
5. **IPC 校验手写**：本票只放共享类型、通道常量与 `IpcResult` 线格式；校验函数在 26 号票实现（DT06）。
6. **错误不跨 contextBridge 抛自定义字段**：invoke 返回 envelope；renderer 用本票的 `call()` helper 解包成本地错误。preload 不自行 throw 带自定义字段的 Error。
7. **图片 URL**：core 暴露纯函数 `storyImageUrl(storyId, fileName)`，返回 `storiette-image://<storyId>/<fileName>`；不向 core 传绝对路径（DT07）。

## 实施要点

建议文件结构（允许等价调整，但四区边界与别名不变）：

```text
src/
  core/
    contracts/        types.ts  errors.ts  ipc.ts  ports.ts  urls.ts  dates.ts
    logging/          logger.ts（端口与脱敏纯函数）
  main/
    index.ts          单实例、窗口、菜单、生命周期
    logging/          file-logger.ts
  preload/
    index.ts          本票先留空壳，26 号票填白名单
  renderer/
    index.html
    src/               App.tsx  main.tsx  styles/  lib/ipc.ts
```

- `electron.vite.config.ts` 配置 `@core` 别名；main/preload/renderer 三份 tsconfig 共享 strict 基线；`package.json.main` 指向 electron-vite 的 main 构建产物（`out/main/index.js`），保证 `electron .` 可启动。
- 窗口 `show: false`，`ready-to-show` 后再显示；`window-all-closed` 时非 macOS 退出。
- CSP 生产版至少：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: storiette-image:; connect-src 'self'`；开发模式按 Vite HMR 需要放宽并在代码注释说明。
- core 纯净度测试：读取 `src/core/**/*.ts`，断言不出现 `from 'electron'`、`from 'node:*'`、`from 'fs'`、`from 'path'`、`from 'child_process'`、`require(`。
- 契约测试：`IPC_CHANNELS` 恰有 15 个 invoke + 1 个 main→renderer 事件；`window.storiette` 类型恰有 15 个方法 + `onGenerationEvent`。
- 错误序列化测试：堆栈不出现在输出；`message` 为中文；`code` 为 `E_*` 常量。
- 日志测试：可注入小容量上限触发轮转；敏感字段零命中。

## 验收标准

- [ ] 干净 checkout 后 `npm ci`、`npm run typecheck`、`npm test`、`npm run format:check`、`npm run build` 全部通过。
- [ ] `npm run dev` 打开恰好一个窗口；再次启动第二实例只聚焦第一窗口，不出现第二窗口。
- [ ] 窗口默认 1080×720，无法缩到小于 880×600；保留 Electron 默认菜单。
- [ ] 生产构建的渲染进程满足 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；页面无法直接 `require`。
- [ ] 生产 CSP 拒绝非 `self` 脚本；`storiette-image:` 图片被允许；开发模式可正常 HMR。
- [ ] `src/core` 纯净度守卫通过；core 中没有任何 Electron/Node 文件系统导入。
- [ ] `ServiceError` 统一为 `{ code, message, details? }`；跨 IPC 序列化不含堆栈；所有 `E_*` 常量与 spec §6.3 一一对应。
- [ ] 日志文件按 5 MB 轮转；`Authorization`、`apiKey`、`enc:v1:`、`Bearer ` 在控制台与文件中零命中。
- [ ] `storyImageUrl('abc', '0.png') === 'storiette-image://abc/0.png'`；日期函数对固定本地时区返回补零 `YYYY-MM-DD`。
- [ ] 应用版本 0.1.0、显示名「小故事工坊」；无遥测/自动更新/外部链接代码。

## 测试映射

- spec §1 技术栈与运行默认、§6.2 契约形状、§6.3 错误模型、§6.4 安全基线中的配置面。
- 本票测试不覆盖业务行为；只覆盖契约、配置、日志、日期、URL 纯函数与 core 纯净度。

## 工件引用

- [spec.md](../spec.md) §1、§6.2、§6.3
- [GLOSSARY.md](../../../GLOSSARY.md)
- [ADR-0002](../../../docs/adr/0002-api-keys-encrypted-write-only.md)（仅约束本票不泄露密钥）

## 风险

- Electron 45.5.0 必须是精确版本；安装失败就停下报告，不得静默换版本（S2）。
- Tailwind 大版本差异会影响配置写法；以实现时 lockfile 为准，不在票里锁死大版本。
- 契约改动成本高：本票完成后，下游票应先读 `src/core/contracts/` 再动手。

## Comments

- Date: 2026-12-03
- Merge: `93e4ac7`
- 验证：`npm ci`、`typecheck`、`npm test`、`format:check`、`build` 全绿；单窗口/最小尺寸/单实例由实现者冒烟，后续 `assembly-smoke` 与 E2E 复核 preload 白名单（15+1）与安全配置。
- 说明：`.qoder/` 代理 worktree 目录已加入 `.gitignore`（`a372000`）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
