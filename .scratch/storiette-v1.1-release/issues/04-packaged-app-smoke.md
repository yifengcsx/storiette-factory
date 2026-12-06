# 04: 打包产物冒烟（门禁②）

Type: task
Status: resolved
Blocked by: 03

## Question

对 03 产出的打包 `.app`（不是源码构建）执行关键路径冒烟，并把脚本固化入库、可重复执行。内容：

- 参考 `tmp/release-v1/test-packaged-app.mjs`（v1.0.0 一次性脚本）与既有 `scripts/*-smoke/run.mjs` 风格，新增 `scripts/packaged-smoke/run.mjs`。
- 冒烟覆盖：以隔离临时 profile（`STORIETTE_USER_DATA_DIR`）启动打包应用；窗口与书架空态出现；设置页打开；关键 IPC 正常（创建/读取空库）；主进程无未捕获错误；退出码可控。
- 静态核验：Info.plist `CFBundleIconFile` 指向的 `.icns` 存在于 Resources；asar 内 `package.json` 版本 1.1.0；应用包 `_CodeSignature` 存在与否记录在案（identity:null 跳过重签时依赖 Electron 自带 ad-hoc 签名）。
- 证据（日志、截图）写入 gitignored `tmp/`；Dock 可视化目视不在本票（属 06 用户验收）。

## 验收

- [ ] 对 03 的打包 `.app` 冒烟通过；脚本入库后可在新产物上重复运行。
- [ ] 静态核验三项记录齐全（图标、asar 版本、签名状态）。
- [ ] 真实用户库与真实密钥零访问。

## Answer

- Date: 2026-12-06
- 脚本入库：[scripts/packaged-smoke/run.mjs](../../../scripts/packaged-smoke/run.mjs)（基于 `tmp/release-v1/test-packaged-app.mjs` 的 Playwright-Electron 方案，改为可重复执行）；npm script `smoke:packaged`（需先有 `dist/` 产物）；证据写 gitignored `tmp/packaged-smoke/`（summary.json、main-process.log、截图）。
- 运行结果（对 03 的 `dist/mac-arm64/小故事工坊.app`）：**通过**。
  - 静态：`CFBundleName=小故事工坊`、`CFBundleIdentifier=com.storiette.factory`、`CFBundleShortVersionString=1.1.0`；`CFBundleIconFile=icon.icns` 且 Resources 内存在；asar 内 `package.json` 版本 1.1.0；`_CodeSignature` **不存在**（identity:null 跳过重签，属预期）。
  - 运行：隔离临时 profile 启动成功；书架空态文案「书架还空着」出现；`listStories({})` 返回 0 篇、`getSettings()` 成功；设置页可打开；`library.db` 与 `logs/main.log` 正常创建；主进程输出零错误行。
- 关键事实：**未签名（identity:null）的打包应用可在 arm64 本地直接启动**（Electron 自带 linker-signed ad-hoc 签名满足运行要求），无需改用 `identity: "-"`。下载分发后的 Gatekeeper 隔离属性仍按发布文案的官方「仍要打开」流程处理。
- 提交：8120750（脚本与 npm script）。
- 边界：真实用户库与真实密钥零访问（隔离 tmp profile）。