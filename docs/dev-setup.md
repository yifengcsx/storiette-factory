# 开发环境与双 ABI

## 环境

- Node.js 24（本项目在 v24.22.2 验证）、npm。
- 首次拉取：`npm ci`。若 Electron 二进制未随安装脚本下载，可显式补装：

  ```bash
  ELECTRON_MIRROR=https://repo.huaweicloud.com/electron/ node node_modules/electron/install.js
  ```

## better-sqlite3 与双 ABI（DT05）

`better-sqlite3` 是原生模块。应用运行在 Electron 的 Node ABI 下，而 Vitest 跑在系统 Node 的 ABI 下。仓库不用 `postinstall` 猜环境，而是让两个入口显式重建：

| 命令 | 先执行 | 用途 |
|---|---|---|
| `npm test` | `npm run rebuild:node`（`npm rebuild better-sqlite3`） | Node ABI 下跑真实 SQLite 测试 |
| `npm run dev` | `npm run rebuild:electron`（`electron-rebuild -f -w better-sqlite3`） | Electron ABI 下开发 |
| `npm run build` | `npm run rebuild:electron` | Electron ABI 下构建 |

CI 顺序：`npm ci` → `npm test`（Node ABI）→ `npm run test:e2e`（Electron ABI，31 号票接入）。手动切换后请重新跑对应入口，不要跳过重建。

## E2E（Playwright-Electron）

`npm run test:e2e` 先 `npm run build`（含 Electron ABI 重建），再用 Playwright 启动构建产物 `out/`。每个用例使用独立的临时 userData，文本与图像接口由本地 stub 服务模拟（`STORIETTE_IMAGE_BASE_URL` 等测试钩子只在 `STORIETTE_E2E=1` 时生效），自动化不访问真实 AI。失败时临时目录保留并打印路径，trace/截图写入 `tmp/e2e-artifacts`；`npm test` 里的 `tests/**/*.test.ts` 用真实 `validateStory` 校验故事夹具。

`better-sqlite3` 13.2.0 通过平台 prebuild（Node-API）加载；实测 Node 24（ABI 137）与 Electron 45.5.0（ABI 150）都能直接打开 `:memory:`。脚本仍保留，以兼容将来改回 node-gyp 编译或升级依赖。

## 手动验证 Electron ABI

```bash
npm run rebuild:electron
npx electron scripts/check-electron-sqlite.cjs
# 期望输出：electron=45.5.0 abi=150 sqlite=… load=ok
```

脚本只打开 `:memory:` 并查询 `sqlite_version()`，不读写用户数据；失败以非零码退出。

## 测试数据库

测试使用真实 SQLite：`openDatabase(':memory:')` 覆盖多数行为，文件库（迁移备份、WAL）写入 `mkdtemp` 临时目录，`afterEach` 删除；不会触碰 `<userData>/library.db`。