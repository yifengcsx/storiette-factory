# 17 SQLite 迁移、故事仓库与设置存储

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11
Spec: [spec.md](../spec.md) §2.1–2.5、§2.4
Phase: P2 适配器

## 目标

落地本地持久化的真实实现：`better-sqlite3` 打开/迁移、v1 三表 schema、`StoryRepository`、`SettingsStore`。本票同时验证「Electron ABI 与 Node 测试 ABI」双运行策略（DT05）。

## 范围

**做**

- 依赖 `better-sqlite3` 与 `@electron/rebuild`（devDependency）。
- `src/main/db/`：
  - `open-database.ts`：打开 `<userData>/library.db`，`journal_mode=WAL`、`foreign_keys=ON`；失败抛 `E_DB`。
  - `migrations.ts`：`Migration[]` 有序、只进不退；v1 初始迁移在单事务内执行，成功后最后写 `PRAGMA user_version = 1`。
  - v1 schema 与 spec §2.2 逐字一致：`stories`、`story_illustrations`、`settings`、`idx_stories_created_at`。
  - 从 v2 起迁移前复制 `library.db.bak-v<old>`；本票用一个测试迁移验证备份逻辑。
- `src/main/repositories/story-repository.ts`：
  - 实现 11 号契约中的 `StoryRepository`。
  - `insertStory(story, illustrations)`：单事务插入故事与插图行；任一失败回滚。
  - `list({ tag? })`：`created_at DESC`；标签筛选匹配 `main_tag` 或 `sub_tags_json` 中任一值（SQLite JSON1）；返回 `StorySummary` 投影。
  - `load(storyId)`：返回 `StoryDetail` 所需数据（含插图行，不含诊断/去重字段）。
  - `exists(storyId)`、`recent(5)`（`title/one_liner/main_tag/ending_form`）、`listAllForExport()`（完整故事 + 插图行）。
  - SQL 全用预编译语句，不拼接。
- `src/main/repositories/settings-store.ts`：
  - 实现 11 号契约中的 `SettingsStore`：`get(key)`、`set(key, value)`、`all()`、`delete(key)`。
  - 默认值在代码中应用（不预填 DB）：`text.baseUrl=''`、`text.model=''`、`reader.fontSize='m'`、`reader.nightMode='0'`、`reader.pinyinVisible='1'`、`studio.lastAgeBand='6-7'`；密钥无默认。
- npm scripts：在 11 的脚本基础上把 `test` 设为 `npm run rebuild:node && vitest run`；新增 `rebuild:node`、`rebuild:electron`；`dev` 设为 `npm run rebuild:electron && electron-vite dev`；`build` 设为 `npm run rebuild:electron && electron-vite build`；`test:e2e` 在 31 落地时设为 `npm run rebuild:electron && playwright test`。双 ABI 说明写进新增的 `docs/dev-setup.md`，不改 README 产品正文。
- 测试：真实 SQLite 临时文件 + `:memory:`；覆盖 schema、约束、JSON1 筛选、排序、级联、迁移、备份、往返、设置默认值。

**不做**

- 不做 DB 失败时的 Electron 错误对话框与退出（26 号票装配）。
- 不做导出/导入 ZIP（22 号票）、不做插图文件移动（18 号票）、不做启动清扫（18 号票）。
- 不做设置加密（21 号票）；本票只存/取字符串，密钥值以密文形式由 21 写入。
- 不加 DB CHECK 约束标签/结局枚举（spec §2.2；校验在 core）。

## 本票决定（推荐方案）

1. **双 ABI 策略（DT05）**：应用运行用 Electron ABI；Node 测试前重建为 Node ABI。两个脚本显式存在，不靠 `postinstall` 猜环境。CI 顺序：`npm ci` → `npm test`（Node ABI）→ `npm run test:e2e`（Electron ABI）。
2. **`SettingsStore` 存字符串**：加密、类型转换、默认值语义由 21 号 SettingsService 处理；本票只做键值存取。
3. **`listAllForExport` 一次查询故事 + 插图**：避免 N+1；导出包需要完整字段与插图行。
4. **迁移备份只在 v2+**：v1 首次建库不备份；用测试迁移覆盖备份路径。
5. **DB 打开失败抛类型化错误**：不自动重建、不清空、不换库（S15）；由 26 号票显示阻塞错误并退出。
6. **故事 id 不强制 UUID 形状**：生成时用 UUID v4，但仓储按 TEXT 原样存取；导入包可能来自未来版本，形状校验留给 22/25。

## 实施要点

- schema 直接复制 spec §2.2；注意 `user_version` 是事务内最后一步，不能在建表前写。
- `story_illustrations` 主键 `(story_id, scene_index)`，另有 `UNIQUE (story_id, after_paragraph)`；`ON DELETE CASCADE` 仅为将来预留，不实现删除 UI。
- 标签筛选 SQL 建议：

```sql
SELECT ... FROM stories
WHERE (? IS NULL OR main_tag = ? OR EXISTS (
  SELECT 1 FROM json_each(stories.sub_tags_json) WHERE value = ?
))
ORDER BY created_at DESC;
```

- JSON 列写入用 `JSON.stringify`；读取时解析；坏 JSON 视为 `E_DB`（数据损坏，不静默跳过）。
- `created_at` 是 ISO UTC 字符串；排序按字符串排序即可（同格式）。
- `word_count` 由调用方传入（23 用 14 的 CJK 计数）；导入时 22 重算后传入。
- 迁移数组每项含 `version`、`up(db)`；执行时逐项在事务内跑，成功后写 `user_version`；不要用 `db.exec` 拼接用户输入。
- `SettingsStore.all()` 只返回已存在的键；默认值由 21 合并。
- 测试夹具：用两个故事、三张插图，覆盖主标签/辅标签筛选、排序、级联、唯一约束。

## 验收标准

- [ ] `npm run test` 与 `npm run dev` 均能在干净环境跑通：前者 Node ABI 真实 SQLite 测试，后者 Electron ABI 启动；切换命令写入文档。
- [ ] 初始迁移后 `user_version = 1`；三表、索引、外键、唯一约束存在（用 `sqlite_master` 断言）。
- [ ] 插入/读取/列表往返正确；`paragraphs`、`sub_tags`、`seed`、`self_check` JSON 往返不丢字段。
- [ ] 标签筛选：主标签命中、任一辅标签命中、无匹配返回空；不建标签关联表。
- [ ] 排序：`created_at DESC`；同时间戳时顺序稳定（可加 id 兜底，但不要改变 spec 排序语义）。
- [ ] `(story_id, scene_index)` 重复插入失败；`(story_id, after_paragraph)` 重复插入失败；删除故事时插图级联删除。
- [ ] 迁移器按顺序执行、只进不退；测试迁移执行前生成 `library.db.bak-v<old>`。
- [ ] DB 打开/迁移失败抛 `E_DB`，不自动重建、不清空、不换新库。
- [ ] `SettingsStore` 默认值语义正确：未写入时读取返回默认；写入后覆盖；`all()` 不返回未写入键。
- [ ] `listAllForExport` 返回全部故事与全部插图行；`recent(5)` 最多 5 条且字段正确。
- [ ] SQL 全部预编译；测试中无字符串拼接 SQL。

## 测试映射

- spec 覆盖 D：初始迁移、三表约束、往返、JSON1 筛选、排序、级联、迁移备份。
- spec §2.4 设置键与默认值；§2.5 迁移与启动失败（错误类型部分）。

## 工件引用

- [spec.md](../spec.md) §2.1–2.5
- [08 数据模型与 IPC](../issues/08-data-model-ipc.md) D1–D5（已被 spec 收拢；以 spec 为准）
- [ADR-0001](../../../docs/adr/0001-persist-only-finished-stories.md)

## 风险

- `better-sqlite3` 双 ABI 是本票最大风险；先写一个最小冒烟：Node 测试打开 `:memory:`，Electron 启动打开临时文件，再写业务。
- `@electron/rebuild` 与 Electron 45.5.0 的兼容性若失败，停下报告，不得换用其他 SQLite 实现。
- JSON1 在 better-sqlite3 的编译选项中默认可用；若不可用，停下报告，不改 schema 为标签表。
- 迁移测试会创建临时文件；测试结束必须清理，避免污染 `userData`。

## Comments

- Date: 2026-12-03
- Merge: `42d3383`
- 验证：真实 SQLite 测试（临时文件 / :memory:）；schema、JSON1 筛选、排序、约束、级联、迁移备份；Node 测试与 Electron 45.5.0（ABI 150）真实加载双验证。
- 说明：better-sqlite3 13.2.0 使用 N-API 预编译，`rebuild:node` 为幂等空操作；`rebuild:electron` 与 `npm run build` 正常。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
