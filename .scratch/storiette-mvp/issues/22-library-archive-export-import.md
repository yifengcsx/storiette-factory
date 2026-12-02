# 22 库导出/导入归档

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11、14、17、18
Spec: [spec.md](../spec.md) §2.6
Phase: P2 适配器

## 目标

实现版本化 ZIP 故事库归档：导出全部故事与插图（不含设置/密钥），导入按 id 合并且永不覆盖，逐篇事务，坏一篇只跳过该篇，manifest 级损坏整包拒绝。

## 范围

**做**

- `src/core/archive/`：
  - `manifest.ts`：manifest 类型、`format_version = 1`、必需字段/形状校验；故事对象与插图条目校验。
  - `path-safety.ts`：zip-slip 防护纯函数（拒绝绝对路径、`..`、反斜杠越界、空名、控制字符）。
  - `LibraryArchive` 接口的使用（11 号契约）：导出/导入结果类型。
- `src/main/archive/zip-library-archive.ts`：真实实现，依赖 `yazl` + `yauzl`（DT09）、`StoryRepository`、`IllustrationStore`、`CJK 计数器`、`Clock`、`Logger`。
- 导出：
  - 包布局 `manifest.json` + `images/<storyId>/<sceneIndex>.<ext>`；单 ZIP。
  - 数据范围：全部故事与全部插图；**不含 settings/密钥**；不含生成中会话。
  - 默认文件名 `storiette-library-YYYYMMDD.zip`（由 main 保存框建议名；本票提供纯函数）。
  - 先写临时文件再原子改名为目标；用户取消保存框返回 `cancelled`（由 26 处理，本票返回结果类型）。
  - 清单字段按 spec §2.6；`exported_at` 用 Clock ISO UTC；`app_version` 0.1.0。
- 导入：
  - 解包到临时目录；读取 `manifest.json`。
  - `format_version` 缺失/非法 → `E_IMPORT_FORMAT`；`> 1` → `E_IMPORT_VERSION`；manifest 级失败整包不导入。
  - 按 id 合并：库中已存在同 id → 跳过（`skipped++`），不覆盖、不合并。
  - 逐篇事务：校验故事对象 → 复制插图到 `illustrations/<id>/` → 事务插入 `stories` + `story_illustrations`；任一步失败回滚该篇、删除已复制文件、`failed++` 并把原因加入 `warnings`，继续下一篇。
  - 必需字段：`id`、`created_at`、`age_band`、`mode`、`title`、`one_liner`、`paragraphs`、`visual_anchor`、`main_tag`、`sub_tags`、`ending_form`、`word_count`、`text_model`、`image_model`、`prompt_version`、`self_check`、`illustrations`（至少 1 张）；`inspiration`/`seed` 可选；未知字段忽略。
  - 导入时**重算** `word_count`（CJK 口径）并以重算值落库；标签与结局只校验类型与非空，不强制当前 25/8 枚举（S16）。
  - 导入不触碰设置与密钥；导入后由调用方重新 `list`（30/27）。
  - ZIP 条目路径必须先过 `path-safety`；解包不得写出临时目录。
  - 失败码：`E_IMPORT_FORMAT`、`E_IMPORT_VERSION`、`E_IMPORT_IO`、`E_EXPORT_IO`。
- 测试：真实临时目录 + 小 ZIP 夹具；覆盖导出清单、导入合并、重复导入、坏一篇、坏 manifest、高版本、zip-slip、缺图、字数重算、设置不动。

**不做**

- 不弹保存/打开对话框（26）。
- 不写设置页 UI（30）。
- 不做导入后的书架刷新（30/27）。
- 不实现备份/恢复 UI、增量导出、加密包。
- 不用生成期硬校验器（14）；导入只做类型/形状校验（S16）。

## 本票决定（推荐方案）

1. **`yazl` + `yauzl`**：纯 JS、无原生 ABI、流式；导出先写 `.tmp` 再 rename（DT09）。
2. **导入先解到临时目录**：所有条目路径校验通过后才读内容；结束后删除临时目录。
3. **逐篇事务边界**：一篇一个事务；图片复制在事务外、失败手动删除；不做整包回滚（manifest 级失败除外，因为还没写入）。
4. **重算 `word_count`**：用 14 的 `cjkCount(paragraphs.join(''))`；忽略清单里的值。
5. **标签/结局只校验类型**：`main_tag` 非空字符串、`sub_tags` 字符串数组、`ending_form` 非空字符串；不查 25/8。
6. **插图至少 1 张**：`illustrations` 为空或缺失 → 该篇 failed；`scene_index`/`after_paragraph` 校验整数与唯一性（与 schema 对齐）。
7. **导出取消不是错误**：26 的 handler 把对话框取消映射为 `{status:'cancelled'}`；归档层只处理已选路径。
8. **默认文件名用本地日期**：`storiette-library-${formatLocalDate(clock.now().toISOString())}.zip`；保存框负责覆盖确认，归档层对已选路径直接覆盖（先临时文件再 rename）。
9. **导入临时目录**：在 `<userData>/tmp/import-<uuid>/` 解包；成功/失败都删除；不把临时目录路径回传渲染层。

## 实施要点

- manifest 示例按 spec §2.6；`self_check` 原样携带，不参与导入校验（只需是对象）。
- 导出时从 `repo.listAllForExport()` 拿完整记录；插图文件从 `IllustrationStore.resolveFinalPath` 读；文件扩展名取 `file_name` 后缀。
- ZIP 条目名统一 `/` 分隔；不使用绝对路径；`manifest.json` 是根条目。
- 导入校验顺序：
  1. ZIP 可打开（`E_IMPORT_FORMAT`/`E_IMPORT_IO`）；
  2. 根 `manifest.json` 存在且 JSON 可解析（`E_IMPORT_FORMAT`）；
  3. `format_version` 合法且 `<= 1`（`E_IMPORT_FORMAT`/`E_IMPORT_VERSION`）；
  4. `stories` 是数组；
  5. 逐篇校验，失败只影响该篇。
- 图片复制路径：`images/<storyId>/<sceneIndex>.<ext>` → `illustrations/<storyId>/<fileName>`；`file_name` 取 basename，禁止路径分隔符。
- 事务插入失败时：删除该篇已复制的插图目录；若目录是已存在故事的一部分，不得删除（已存在的 id 已跳过，不会进入复制）。
- 重复导入同一包：全部 `skipped`，不产生文件变化。
- 导入结果 `{ imported, skipped, failed, warnings }`；warnings 每条含 storyId 与原因，不含密钥/路径全文（可含文件名）。
- 导出结果 `{ filePath, storyCount, illustrationCount }`；`filePath` 是用户选择的展示路径（允许回传），内部路径不暴露。
- 测试用 zip-slip 条目：`../evil`、`/abs`、`images\\..\\evil`、空名；断言拒绝且无文件写出临时根。

## 验收标准

- [ ] 导出 ZIP 含 `manifest.json` 与全部故事插图；清单字段与 spec 示例一致；不含 settings/密钥。
- [ ] 默认文件名纯函数返回 `storiette-library-YYYYMMDD.zip`，日期按本机时区、用注入 Clock 可测。
- [ ] 导出先写临时文件再原子改名；目标已存在时由保存框确认，归档层覆盖目标。
- [ ] 导入按 id 合并且不覆盖；重复导入全部 skipped；导入后 `list` 能看到新故事。
- [ ] 坏一篇：该篇 failed，其他篇 imported；已复制文件被清理；warnings 有原因。
- [ ] manifest 缺失/非法 → `E_IMPORT_FORMAT`，整包不导入；`format_version > 1` → `E_IMPORT_VERSION`。
- [ ] 缺少必需字段/插图 → 该篇 failed；未知字段忽略；可选字段缺失可接受。
- [ ] 导入重算 `word_count`：清单写 999，落库为实际 CJK 计数。
- [ ] 标签/结局不在当前 25/8 也能导入（只校验类型），不触发硬校验错误。
- [ ] zip-slip 四类路径全部拒绝；临时目录之外无文件写出。
- [ ] 导入不读写 settings 表；假密钥在导出包中零命中。
- [ ] 测试全用临时目录；结束后清理。

## 测试映射

- spec 覆盖 E 的全部条目；§2.6 导出/导入语义；S16。
- 23 号票只委托，不再重复实现校验。

## 工件引用

- [spec.md](../spec.md) §2.6
- [08 数据模型与 IPC](../issues/08-data-model-ipc.md) D13–D15
- [GLOSSARY.md](../../../GLOSSARY.md)（库导出包）

## 风险

- ZIP 库 API 细节（yauzl 的 lazy entries、yazl 的 addBuffer/addFile）以实现时版本为准；先写最小导出/导入探针。
- 导入逐篇事务与文件复制的顺序容易留下半成品；必须测试「DB 插入失败后文件被删」。
- 高版本拒绝只看 `format_version`，不要试图猜测未知字段语义。
- 导入包可能很大（约 6 MB/张）；流式处理，不把整包读进内存（至少图片条目流式复制）。

## Comments

- Date: 2026-12-03
- Merge: `45dc779`
- 验证：导出清单/全插图/不含密钥、临时文件+改名、导入合并/重复 skipped/坏篇继续/坏 manifest 与高版本拒绝/zip-slip 四类/字数重算/非枚举标签；23 用例。
- 说明：导出结果按契约只返回 `LibraryExportSummary`，`filePath` 由 26 与对话框组合；`format_version` 非整数按 `E_IMPORT_FORMAT`（高于 1 才 `E_IMPORT_VERSION`）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
