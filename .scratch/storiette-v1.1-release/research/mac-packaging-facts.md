# macOS 打包与发布事实调研

Date: 2026-12-06
用于：storiette-v1.1-release 地图建图盘问（票 01）
方法：mpq-researcher 子代理查证一手来源（Electron 官方仓库、electron-builder 文档与源码、Apple 支持文档、GitHub 计费文档）；本地打包实证引用 v1.0.0 的一次性 `tmp/release-v1/` 配置与产物。

## 1. Electron 45 最低 macOS 与签名

- v45.5.0 README 的 Platform support 明写 `macOS (Ventura and up)`；`breaking-changes.md` 的 44.0 节 "Removed: macOS 12 support" 说明 Chromium 已移除 macOS 12 支持。⇒ **最低 macOS 13**。
- 本机实证（`node_modules/electron/dist/Electron.app`）：`LC_BUILD_VERSION` 的 minos 回落为 13.0；二进制为 adhoc、linker-signed。
- Apple 原文：Apple Silicon 上原生 arm64 代码必须有有效签名才能执行，可以只是 ad-hoc 签名。⇒ arm64 运行至少需要 ad-hoc 签名；Electron 预编译二进制自带。

## 2. electron-builder

- npm `latest` = **26.18.0**（2026-10-20）；**26.18.1**（2026-10-26，含 macOS `mac.extendInfo`/ATS 修复）只挂在 `v26` tag ⇒ **显式钉 26.18.1**。
- dmg + zip 是 macOS 默认 target（Squirrel.Mac 默认 dmg+zip）；支持 `--arm64` / `--universal`。
- 未发现 macOS 上 Electron 44/45 的已知破坏性问题（changelog 有 Electron 45 专项修复，仅 Windows `electron_wer.dll`）。
- **签名语义纠正**：`identity: null` 是「完全跳过签名」；ad-hoc 是 `identity: "-"`。`hardenedRuntime` 默认 true；未签名/adhoc 时 library validation 会拒绝异 TeamID 的 Electron framework，须 `hardenedRuntime: false`（或加 `com.apple.security.cs.disable-library-validation`）。v1.0.0 一次性配置恰为 `identity: null` + `hardenedRuntime: false`，产物冒烟已通过。

## 3. Gatekeeper / 公证

- Apple 支持文档（更新于 2026-05-27）只记载一条路径：先尝试打开 → 系统设置 → 隐私与安全性 → 「仍要打开/Open Anyway」 → 再确认。右键/Control-点击「打开」捷径自 Sequoia 起不再被官方记载（未找到 Apple 原始公告，只能确认「官方文档不再支持」）。
- 若签名被破坏（如先签名后改包），提示会变成「已损坏」，此时「仍要打开」可能不出现。
- 公证要求 Developer ID Application 证书；Apple 明确排除 Mac Distribution、**ad-hoc**、Apple Developer 与本地开发证书 ⇒ **ad-hoc/未签名无法公证**。Apple Developer Program 会员费 99 美元/年。
- `xattr -d com.apple.quarantine` 属社区做法，Apple 官方文档未列为放行方式 ⇒ 不写入正式用户指引。

## 4. GitHub Actions（本图不采用）

- 公共仓库的标准 GitHub-hosted runner（含 macOS）免费；larger runner 计费。
- 现行按分钟美元计价：macOS 3/4-core $0.062/min，Linux 2-core $0.006/min。

## 5. Dock 图标

- 打包后 Dock 图标来自应用包内 `CFBundleIconFile`；electron-builder 会写入该键并把 `.icns` 放进 Resources（默认取 `build/icon.icns`；本项目需显式指向 `resources/icon.icns`）。
- `app.dock.setIcon` 仅为运行时覆盖，可选。

## 来源

- [Electron v45.5.0 README §Platform support](https://github.com/electron/electron/blob/v45.5.0/README.md#platform-support)
- [Electron v45.5.0 breaking-changes: Removed macOS 12 support](https://github.com/electron/electron/blob/v45.5.0/docs/breaking-changes.md)
- [Apple Platform Security — Rosetta 2 / unsigned code](https://support.apple.com/guide/security/rosetta-2-on-a-mac-with-apple-silicon-secebb113be1/web)
- [electron-builder v26 macOS docs](https://www.electron.build/v26/docs/mac)
- [electron-builder versions (npm)](https://www.npmjs.com/package/electron-builder?activeTab=versions)
- [electron-builder CHANGELOG](https://github.com/electron-userland/electron-builder/blob/master/CHANGELOG.md)
- [Apple Support 102445 — Safely open apps on your Mac](https://support.apple.com/en-us/102445)
- [Apple — Notarizing macOS software before distribution](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
- [Apple Developer Program — pricing and fees](https://developer.apple.com/programs/whats-included/)
- [GitHub — Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [GitHub — Actions runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)
- [Electron dock.setIcon](https://github.com/electron/electron/blob/v45.5.0/docs/api/dock.md)
- [Apple — CFBundleIconFile](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundleiconfile)