# 01: 打包与发布事实调研

Type: research
Status: resolved
Blocked by: （无）

## Question

macOS 打包发布需要先确认的外部事实：Electron 45 的最低 macOS 版本与 arm64 签名要求；electron-builder 的当前版本、对 Electron 45 的兼容性与 macOS target/签名配置语义；未签名/adhoc 应用的 Gatekeeper 行为与官方放行路径；公证的前置条件；Dock 图标来源。

## Answer

（2026-12-06 于建图盘问期间由研究代理完成，结论已并入地图 Notes。）

1. **Electron 45 最低 macOS 13（Ventura）**：v45.5.0 README 的 Platform support 明写 `macOS (Ventura and up)`；breaking-changes 44.0 移除 macOS 12 支持。arm64 至少需要 ad-hoc 签名，Electron 预编译二进制自带 linker-signed ad-hoc 签名。
2. **electron-builder**：npm `latest` = 26.18.0；**26.18.1**（2026-10-26，含 macOS `mac.extendInfo`/ATS 修复）只挂在 `v26` tag ⇒ 钉 26.18.1。dmg+zip 为 macOS 默认 target，支持 arm64/universal。`identity: null` = **跳过签名**（不是 ad-hoc；ad-hoc 是 `identity: "-"`）；`hardenedRuntime` 默认 true，跳过签名/adhoc 时须 `hardenedRuntime: false`（或关库校验），否则 Electron framework 会被 library validation 拒绝。
3. **Gatekeeper / 公证**：Apple 现行支持文档只记载「打开 → 系统设置 → 隐私与安全性 → 仍要打开」；右键/Control-点击「打开」捷径自 Sequoia 起不再被官方记载。`xattr -d com.apple.quarantine` 属社区做法，不写入正式指引。公证必须 Developer ID Application 证书（Apple 明确排除 ad-hoc），会员费 99 美元/年。
4. **GitHub Actions**：公共仓库标准 runner 免费；macOS runner $0.062/min。本图不采用。
5. **Dock 图标**：打包后 Dock 图标来自 bundle `CFBundleIconFile`（electron-builder 默认取 `build/icon.icns`；本项目需显式指向 `resources/icon.icns`）；`app.dock.setIcon` 仅为运行时覆盖。

完整来源清单见 [research/mac-packaging-facts.md](../research/mac-packaging-facts.md)。