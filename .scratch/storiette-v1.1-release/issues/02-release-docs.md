# 02: 发布文案与安装文档

Type: task
Status: resolved
Blocked by: （无）

## Question

产出 v1.1.0 的发布文案与安装文档并入库，使最终发布候选提交包含全部文档。内容：

- 新增 `docs/release-notes-v1.1.0.md`，结构沿用 `docs/release-notes-v1.0.0.md`：日期/版本/平台（macOS arm64，最低 macOS 13）、v1.1 变更摘要（书架删除、随机惊喜方向性、App 图标、年龄带扩展、人类主角、创作进度与失败体验、生成成功率改进）、验证证据（先写占位「以 04–05 门禁记录与 GitHub Release body 为准」，06 发布前回填）、已知限制、安装与首次打开指引、SHA-256 说明。
- README 新增「安装（macOS）」短章节：下载 dmg → 打开 → 拖入 Applications → 首次打开按官方「仍要打开」流程；系统要求 macOS 13+；数据位置 `~/Library/Application Support/小故事工坊`；v1.0 源码用户升级说明（书架/插图/设置无缝继承、API key 需重设）。
- 已知限制至少覆盖：文本接口 240 秒后仍可能超时（21 号记录 3/6）、850–900 字上界未被真实样篇覆盖、跨篇插图风格漂移、拼音词典非 100%、应用未签名（Gatekeeper 提示属预期）。
- 不修改历史 v1.0.0 Release 的 body；不写入任何密钥、签名 URL 或完整提示词。

## 验收

- [ ] 两份文档入库且通过 `format:check`；文案不含密钥/签名 URL。
- [ ] 安装指引与 Gatekeeper 官方路径一致（不出现 xattr）；声明最低 macOS 13。
- [ ] 提交为 docs-only，且先于版本提交（03）。

## Answer

- Date: 2026-12-06
- 产出：`docs/release-notes-v1.1.0.md`（新建：版本/平台、v1.1 变更摘要、安装与 Gatekeeper 官方放行流程、源码升级 key 重输说明、已知限制、验证证据占位待 06 回填）；`README.md`（新增「安装（macOS）」章节；同步更新状态行、应用图标段、当前版本不做清单、已知限制表述，文档导航新增 v1.1.0 发布说明条目）。
- 校验：`tests/docs/product-copy.test.ts` 15/15 通过（含 README 本地链接可解析）；Markdown 被 `.prettierignore` 排除（`*.md`），不参与仓库级 `format:check`。
- 发现：`main`（ae86e4c）上 `npm run format:check` 既有失败——4 个测试文件漂移，与本票改动无关（文件零 diff）⇒ 登记票 07，03 号票改为 Blocked by 02, 07。
- 提交：099f9c7（docs-only：`README.md` + `docs/release-notes-v1.1.0.md`），先于 03 的版本提交。
- 边界：安装章节按 draft-first 流程撰写，下载以正式发布的 Releases 为准；「验证证据」为占位，由 06 回填。