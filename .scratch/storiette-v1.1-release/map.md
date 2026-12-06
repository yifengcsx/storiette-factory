# 小故事工坊 · v1.1.0 发布地图（macOS 构建 + GitHub Release）

Label: wayfinder:map
Status: open

## Destination

GitHub 上出现已发布的 v1.1.0 Release：附带可下载的 macOS arm64 dmg + zip + SHA-256 校验和，安装指引（Gatekeeper 官方放行流程）与已知限制齐全；用户完成人工首装验收（含 Dock 目视），家人机器可安装打开且旧书架数据无缝继承。

## Notes

- **本图包含执行（2026-12-06 拍板）**：wayfinder 默认只做决策；本 effort 在 Notes 覆盖该默认，任务票把发布真正做完。终点以「Release 已发布 + 用户验收通过」为准。
- **已拍板范围与约束（2026-12-06 盘问，勿再重议）**：
  - 版本 **v1.1.0**：发布 `main` 当前状态（v1.1 全部功能，11–21 号实现票已 resolved）；annotated tag 打在最终发布候选提交上。
  - **受众：家人/熟人自用**；仓库保持 PUBLIC；**不做 Developer ID 签名与公证**（未来公开分发另开 effort）。
  - 签名与分发：electron-builder `identity: null` + `hardenedRuntime: false`（v1.0.0 已实测通过的路径；Electron 45 自带 ad-hoc 签名满足 arm64 运行要求）。Gatekeeper 指引只写 Apple 现行官方路径（打开 → 系统设置 → 隐私与安全性 → 「仍要打开」），**不写 `xattr`**（社区做法、非官方）。
  - 架构 **arm64-only**；最低 **macOS 13（Ventura）**（Electron 45 要求，家人机器已确认全部 ≥13），Release 文案必须写明。
  - 构建通道：**本机打包 + `gh release create` 上传**；GitHub Actions 不在本图。
  - 产物：**dmg + zip + SHA-256 校验和**；**draft-first**——用户人工检查通过后才 publish。
  - 升级接管：userData 路径源码/打包一致（`productName: 小故事工坊`，已在 v1.0.0 打包 asar 内实证）⇒ 书架/插图/设置无缝继承；API key 经 safeStorage 加密、跨签名可能不可读，现有代码优雅降级（`unreadable`、不崩溃、不删数据）⇒ **接受升级后重输两把 key**，不做 keychain 迁移。
  - **发布门禁**（在发布候选提交上执行；门禁后任何代码改动，受影响门禁重跑）：① 自动化全套（typecheck、单测、format:check、build、E2E、5 个冒烟）② 打包产物 Playwright 冒烟 ③ 升级路径冒烟（真实库隔离副本）④ 真实付费生成**不重跑**（沿用 21 号票证据）⑤ 用户人工首装 + Dock 图标目视（完成 21 号遗留）。
  - 文档：新增 `docs/release-notes-v1.1.0.md` + README「安装（macOS）」章节；**不修改**历史 v1.0.0 Release 的 body。
  - 已知限制必须入文案：240 秒后仍有 3/6 超时（模型波动，21 号记录）、样篇 657–693 字未覆盖 850–900 上界、插图风格漂移、拼音词典非 100%（沿用 v1.0 限制）、无签名说明。
- **研究结论（票 01）**：Electron 45 最低 macOS 13；electron-builder 钉 **26.18.1**（26.18.0 的 macOS 修复补丁未进 npm latest）；`identity: null` 是跳过签名（须配 `hardenedRuntime: false`）；adhoc/未签名应用**无法公证**（需 Developer ID）；Dock 图标来自 bundle `CFBundleIconFile`。详见 [research/mac-packaging-facts.md](research/mac-packaging-facts.md)。
- **执行期发现（票 02）**：`main` 既有 `format:check` 漂移（4 个未被触碰的测试文件），已登记票 07 并让 03 依赖；Markdown 被 `.prettierignore` 忽略，docs 不参与 prettier。
- **执行期发现（票 03）**：`scripts/studio-smoke/run.mjs` 仍是 v1.0 口径（8–10 档位与「记忆上次年龄带」），年龄带扩展后从未复跑；已在本票内对齐 v1.1（提交 7613ab0）。`identity: null` 跳过重签 ⇒ zip 无 `_CodeSignature`；**04 已验证该未签名产物可在 arm64 本地直接启动**。
- **执行期发现（票 05）**：真实库副本上 safeStorage 跨签名仍可解密——「不可读警示」未触发（降级路径仍由单测覆盖，票面已登记偏差）；Release 文案保留「API key 可能需要重新输入」的条件性表述。
- **操作注记**：`npm ci` 会清 `node_modules/electron/dist`（安装脚本未获准），必要时用缓存/镜像补装；本机默认 `node` 为 v22（nvm 另有 24）。
- **参考**：`GLOSSARY.md`、`docs/release-notes-v1.0.0.md`、`.scratch/storiette-v1.1/{map.md,handoff-to-spec.md}`、`.scratch/storiette-v1.1/issues/21-manual-acceptance.md`、`docs/agents/issue-tracker.md`。
- **票型对应**：task 按票执行；HITL 票（06）由用户本人完成首装验收与发布确认。

## Decisions so far

- [01 打包与发布事实调研](issues/01-research-mac-packaging-facts.md)：Electron 45 最低 macOS 13；electron-builder 钉 26.18.1（26.18.0 的 macOS 修复补丁未跟进 latest）；`identity: null` = 跳过签名且须 `hardenedRuntime: false`；未签名/adhoc 无法公证；Gatekeeper 现行官方路径为系统设置「仍要打开」，右键打开不再被官方支持；Dock 图标来自 bundle `CFBundleIconFile`。
- [02 发布文案与安装文档](issues/02-release-docs.md)：v1.1.0 发布说明 + README 安装/升级/限制口径入库（提交 099f9c7）；文档契约测试 15/15；发现 main 既有 format 漂移 → 登记票 07，03 改为依赖 02、07。
- [07 修复既有 format:check 漂移](issues/07-format-drift-fix.md)：4 个测试文件 `prettier --write` 修复（提交 5fd2b71），仅格式变化；format:check 全绿、受影响 127 测全过 ⇒ 03 的双阻塞清空。
- [03 打包链路入库与 1.1.0 版本提交](issues/03-packaging-and-version-commit.md)：electron-builder 26.18.1 + yml + dist:mac 入库、版本 1.1.0（含断言）；门禁①全绿（1025 单测、40 E2E、5 冒烟——studio 冒烟已对齐 v1.1）；产出 dmg 131 MB / zip 126 MB + SHA256SUMS 并校验；未签名产物可启动性留给 04。
- [04 打包产物冒烟（门禁②）](issues/04-packaged-app-smoke.md)：`scripts/packaged-smoke` 入库（`npm run smoke:packaged`）；对 03 产物冒烟通过——启动、空库、IPC、设置页、图标/asar 1.1.0 静态核验、主进程零错误；未签名包本地可启动，无需改显式 ad-hoc。
- [05 升级路径冒烟（门禁③）](issues/05-upgrade-path-smoke.md)：经授权用真实库副本升级通过——书架 3/3、旧 8–10 只读、筛选、导出 3 篇/9 图、删后导入恢复；真实库哈希前后一致；实测密钥可读未触发 unreadable（降级路径由单测覆盖，已登记偏差）⇒ 06 解锁。

## Not yet specified

（暂无——路径已在盘问中理清；执行中若发现新决策点，再登记新票。）

## Out of scope

- Developer ID 签名、公证、staple（面向公众分发属另一次 effort）。
- 自动更新、Windows/Linux 构建、GitHub Actions 发布通道。
- keychain 跨签名迁移。
- 修改历史 v1.0.0 Release 的 body。
- 模型/超时进一步优化（240 秒后仍超时属已知限制，只记录不修）。
- 远端陈旧分支清理。