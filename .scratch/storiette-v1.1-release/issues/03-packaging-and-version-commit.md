# 03: 打包链路入库与 1.1.0 版本提交

Type: task
Status: resolved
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

## Answer

- Date: 2026-12-06
- 配置入库：`electron-builder@26.18.1`（devDependency 精确锁定）；新增 `electron-builder.yml`（dmg+zip × arm64、`identity: null`、`hardenedRuntime: false`、`gatekeeperAssess: false`、asar、`npmRebuild: true`、`icon: resources/icon.icns`、artifactName 含版本与架构）；新增 npm script `dist:mac`；`dist/` 本就在 `.gitignore`，无需改动。
- 版本 bump：`package.json` 1.1.0、`src/core/archive/manifest.ts` 的 `APP_VERSION` 1.1.0、`src/main/app-info.test.ts` 与 `src/main/archive/zip-library-archive.test.ts` 断言同步；旧包夹具（`manifest.test.ts`、`v1-upgrade-regression.spec.ts`、`tests/fixtures/v1-library.ts`）保持 `1.0.0` 不动。
- 提交：`9f3041a` chore(release): 1.1.0；`a015a16` electron-builder.yml 过 Prettier；`7613ab0` fix(smoke): studio 冒烟对齐 v1.1 三档年龄带。
- 门禁①（候选 `7613ab0`）：typecheck ✅；单测 **1025/1025**（77 文件）✅；format:check ✅；build ✅；E2E **40/40**（1.8m）✅；冒烟 assembly / library / reader / settings 首轮通过，studio 失败一次。
- 新发现（已在本票内修复）：`scripts/studio-smoke/run.mjs` 仍是 v1.0 口径——断言档位 `6-7,8-10`、切 `8-10`、把「设置记忆上次年龄带」当预期；v1.1 年龄带扩展后该脚本从未复跑（21 号票只复跑 typecheck/单测/build/E2E）。已改为断言三档 `6-7,8-9,10-12`、切换仅会话内生效、返回后回到默认 6–7（与 README「每次重新选择、不记忆」一致），其余断言不变，修复后通过。
- 产物（gitignored `dist/`）：
  - `storiette-factory-v1.1.0-macOS-arm64.dmg`（131 MB，sha256 `a7bed814…fb4fe7`）
  - `storiette-factory-v1.1.0-macOS-arm64.zip`（126 MB，sha256 `34b57ec3…e4026`）
  - `SHA256SUMS` 已生成且 `shasum -a 256 -c` 校验 OK；asar 内 `package.json` 版本实证为 1.1.0。
- 留给 04 的关键事实：`identity: null` 跳过重签，zip 内无 `_CodeSignature` 条目（依赖 Electron 自带 ad-hoc 签名）——**打包应用能否在 arm64 直接启动必须由 04 的打包冒烟验证**；若启动失败，改用 `identity: "-"` 显式 ad-hoc 签名并保持 `hardenedRuntime: false`，然后重跑受影响门禁。
- 边界：未推 tag、未创建 Release；blockmap 文件保留在 dist/ 但不计划上传。