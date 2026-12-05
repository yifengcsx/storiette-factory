# 03: 打包链路入库与 1.1.0 版本提交

Type: task
Status: open
Blocked by: 02, 07

## Question

把 macOS 打包链路正式入库，并把仓库版本推进到 1.1.0，产出 dmg + zip + SHA-256 校验和（本票不发布）。步骤：

- 依赖：devDependencies 钉 `electron-builder@26.18.1`（精确版本）。
- 配置：新增 `electron-builder.yml`——appId `com.storiette.factory`、productName `小故事工坊`、`files: [out/**, package.json]`、`asar: true`、`npmRebuild: true`（better-sqlite3 需按 Electron ABI 重建）、`directories.output` 指向 gitignored 目录（如 `dist/`）、`mac.target: [dmg, zip]` × `arch: [arm64]`、`identity: null`、`hardenedRuntime: false`、`gatekeeperAssess: false`、`category: public.app-category.education`、`icon: resources/icon.icns`、artifactName 含版本与架构。
- 脚本：新增 npm script（如 `dist:mac`）；`.gitignore` 加入产物目录。
- 版本 bump：`package.json` 的 `version: 1.1.0`、`src/core/archive/manifest.ts` 的 `APP_VERSION`、相关测试断言（`src/main/app-info.test.ts`、`src/main/zip-library-archive.test.ts` 等，按 v1.0.0 做法核对全部版本断言）；提交 `chore(release): 1.1.0`。
- 门禁①：在该提交跑全套自动化——typecheck、单测、format:check、build、E2E、5 个冒烟全部通过。
- 打包：产出 dmg + zip；`shasum -a 256` 生成 `SHA256SUMS`；记录产物路径/大小/哈希；解包核验 app.asar 内 `package.json` 版本为 1.1.0。

## 验收

- [ ] 配置与脚本入库，`git status` 无未追踪产物（dist 已忽略）。
- [ ] 门禁①全绿（记录各命令与结果）。
- [ ] dmg、zip、SHA256SUMS 齐备，哈希校验可复现；asar 内版本 1.1.0。
- [ ] 本票不推 tag、不创建 Release。