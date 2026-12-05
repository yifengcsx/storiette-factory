# 04: 打包产物冒烟（门禁②）

Type: task
Status: open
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