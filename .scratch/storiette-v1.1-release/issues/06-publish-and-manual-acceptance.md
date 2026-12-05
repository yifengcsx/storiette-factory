# 06: 打 tag、draft Release 与人工首装验收（HITL）

Type: task
Status: open
Blocked by: 04, 05

## Question

在门禁全绿的前提下完成发布；用户本人参与安装验收并确认发布。步骤：

- 回填门禁证据：把 03–05 的实测结果写入 `docs/release-notes-v1.1.0.md`（docs-only 提交，重跑 `format:check`）。
- 打 tag：在最终发布候选提交上创建 annotated tag `v1.1.0`；推送 `main` 与 tag（推送前用户确认）。
- 创建 draft Release「小故事工坊 v1.1.0」：`gh release create v1.1.0 --draft`，上传 dmg、zip、SHA256SUMS，body 取自 release notes（含安装/Gatekeeper 官方指引与已知限制）。
- 用户人工首装验收：从 draft 下载 dmg → 打开 → 拖入 Applications → 首次启动按「仍要打开」放行 → Dock/Finder 图标目视（完成 21 号遗留）→ 书架/阅读器/设置基本走查。
- 用户确认后 publish；发布后核验 Release 页面资产可下载、哈希与 SHA256SUMS 一致。

## 验收

- [ ] Release 已 publish，资产（dmg/zip/SHA256SUMS）可下载且哈希一致。
- [ ] 用户书面确认首装验收通过（含 Dock 图标）。
- [ ] Answer 记录：候选提交 SHA、tag、资产名/大小/哈希、验收结论、遗留限制清单指针。