# 18: App 图标

Source: [v1.1 spec](../spec.md)

**What to build:** 给 macOS 开发期的应用一个自己的图标（小狐狸提灯坐书堆）：以选定 1024 方形母版生成可重复构建的 `.icns` 与预览 PNG，放在仓库资源目录，并在应用启动后设置 Dock 图标。打包配置、签名/公证与发布分发不在本票。

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] 以 1024 方形母版为唯一源，生成 `.iconset` 10 个条目（16/32@1x@2x、128/256/512 各 1x/2x，最终 1024），用 `iconutil` 生成 `icon.icns`；iconset 保持方形、不预切圆角；16/32 可轻微锐化，不重绘。
- [ ] 生产资产 `resources/icon.icns` 与 `resources/icon.png` 入库；提供可重复执行的生成脚本；不依赖 `.scratch/` 临时目录；`/build/` 继续被 gitignore。
- [ ] macOS 应用启动后使用 `app.dock.setIcon` 指向 `resources/icon.png`，默认 Electron Dock 图标消失；不依赖 `BrowserWindow.icon`（macOS 不适用）。
- [ ] 不新增 electron-builder/打包配置、签名、公证或发布流程。
- [ ] 资源路径在开发运行下可解析；脚本失败时有清晰错误（如非 macOS 环境）。
- [ ] 手工检查项（Dock/Finder 显示、16/32 可辨识、无双圆角）由人工验收票 21 承接。

## Comments

- Date: 2026-12-04
- Merge: `58b9e45`（集成分支 `v1.1-integration`）
- 交付：`resources/icon-master.png`（1024 母版）、`resources/icon.icns`、`resources/icon.png`、可重复 `scripts/generate-icon.sh`（sips + iconutil）、macOS 开发期 `app.dock.setIcon`。
- 验证：脚本幂等、非 macOS 清晰报错、类型/单测/build/E2E 冒烟通过。
- 偏差：16/32 锐化未做（票面可选，sips 不支持且不重绘）；Dock/Finder 人工检查留给 21 号票。