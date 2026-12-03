# 26 主进程装配冒烟报告（v1.1 复跑）

- 日期：2026-12-04
- 系统：macOS 27.2.1（Darwin 27.2.0，arm64）
- Electron：45.5.0（Chromium 156）
- 构建产物：`out/main/index.js`、`out/preload/index.js`、`out/renderer/index.html`
- 隔离：每次运行创建独立临时 userData；默认运行结束删除，`--keep` 保留现场

## 命令

```bash
npm run smoke:assembly          # = npm run build && node scripts/assembly-smoke/run.mjs
node scripts/assembly-smoke/run.mjs --keep   # 复用已构建产物并保留临时目录
```

`npm run build` 会把 `better-sqlite3` 重建为 Electron ABI；冒烟必须跑在构建之后。
`run.mjs` 用 Node 22+ 的全局 `fetch`/`WebSocket` 经 CDP（仅 127.0.0.1，随机端口）读取渲染进程事实，不引入新依赖。

## 探针一：真实启动 + preload 白名单 + IPC 错误

| 事实 | 期望 | 实测 | 结论 |
|---|---|---|---|
| `window.storiette` 方法清单 | 17 个 invoke + `onGenerationEvent` | 18 个键，排序后与 v1.1 spec §1 快照逐项一致 | 通过 |
| `window.ipcRenderer` | 不存在 | `undefined` | 通过 |
| `window.require` / `window.process` | 不存在（sandbox + contextIsolation） | 均为 `undefined` | 通过 |
| `loadStory({storyId:'smoke-missing-story'})` | `E_NOT_FOUND`「故事不存在」 | 与期望一致，无 `stack` 字段 | 通过 |
| `generate({ageBand:'3-4',…})` | `E_INVALID_INPUT` 中文文案 | 「年龄带只能是 6-7、8-9 或 10-12」 | 通过 |
| `updateSettings({text:{proxy:true}})` | 未知键拒绝 | `E_INVALID_INPUT`「text 含未知键：proxy」 | 通过 |
| 临时 userData | `library.db` 与 `logs/main.log` 均创建 | 均存在；正常关闭退出码 0 | 通过 |

## 探针二：DB 失败退出（对话框桩）

用 `db-failure-main.cjs` 在 Electron 内加载同一构建产物，但先把 `dialog.showErrorBox` 换成空实现，避免自动化弹出真实模态框；临时 userData 里把 `library.db` 建成目录，触发打开失败。

| 事实 | 期望 | 实测 | 结论 |
|---|---|---|---|
| 退出码 | 1 | 1 | 通过 |
| 原库路径 | 保持原目录，不被重建/清空/换库 | `library.db` 仍是目录 | 通过 |

## 未覆盖（由单测补足）

- 保存/打开框（导出、导入、PDF）、系统打印：`src/main/ipc/channels.test.ts` 以桩覆盖取消、清洗与 `E_PRINT_IO`，冒烟不弹真实对话框。
- 真实系统打印与「存储为 PDF」仍属 24/31 的手动或 E2E 验收。
- 冒烟会短暂显示应用窗口；CI 无桌面环境时需改为无窗口模式或跳过本探针。