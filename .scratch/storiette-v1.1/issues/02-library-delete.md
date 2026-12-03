# 02 书架删除行为与边界

Type: grilling
Status: resolved
Blocked by: 无
Label: wayfinder:grilling

## Question

拍板书架删除的用户可见行为与边界（方向已于 2026-12-04 与用户确认：首版单篇删除＋二次确认＋硬删，不做回收站/批量，插图文件即时清理——本票细化并核对该方向是否仍成立）：

1. 删除入口：书架卡片上的操作、阅读器内是否也提供；鼠标/键盘可达性。
2. 确认交互与文案：二次确认的强度（对话框/输入书名？）；误删风险与「不可恢复」提示。
3. 删除语义：硬删是否可接受；是否需要「撤销」短窗口；删除后书架刷新与焦点位置。
4. 文件与数据：`story_illustrations` 级联＋插图成品文件即时清理；导出/导入合并的兼容（旧包仍可导入，已删故事不复活）。
5. 边界：正在阅读/正在打印/正在创作时删除的交互；空书架引导。
6. 验收口径：删除后 DB 无行、插图文件无残留、书架与筛选计数正确、失败可诊断。

## Context

- 书架 UI：`src/renderer/src/views/Library.tsx`；视图切换 `src/renderer/src/App.tsx:17-68`。
- IPC 现状：`src/core/contracts/ipc.ts:30-46` 无删除通道；handler 表 `src/main/ipc/channels.ts:186-204`。
- 仓储端口：`src/core/contracts/ports.ts:82-93` 仅 insert/list/load/exists/recent/listAllForExport。
- 级联：`src/main/db/migrations.ts:39-47`（`story_illustrations ... ON DELETE CASCADE`）、`src/main/db/open-database.ts:15`。
- 插图文件与孤儿清扫：`src/main/storage/illustration-store.ts:88-89,217,239-244,246-322`；调度 `src/main/assembly.ts:200-220`。
- 术语：书架 / 故事库 / 故事记录（`GLOSSARY.md`）。

## Answer

- **入口**：仅书架卡片。卡片外层容器右上角一个独立图标按钮（hover/focus 显现、键盘可达），不嵌套在卡片主按钮内；点击弹确认框。阅读器首版不放入口，保持纯阅读。
- **确认交互**：复用现有 `ConfirmDialog` 的视觉与可访问性模式（遮罩、`role="dialog"`、`aria-modal`）。标题「删除《标题》？」；正文「删除后不可恢复，插图会一并删除。」；显示日期与字数以区分同名故事；默认焦点在「取消」，Esc/遮罩点击取消；确认按钮用警示色，请求中禁用并显示「正在删除…」；不要求输入书名。
- **删除语义**：单篇硬删；不做回收站、批量删除、撤销窗口。删除成功后书架重新拉取（App bump `libraryVersion`），不做乐观删除。
- **导入语义（修正地图原表述）**：导入保持「备份恢复」语义——按 id 合并、已存在跳过（`src/main/archive/zip-library-archive.ts:406-411`）；已删故事若存在于旧导出包中，导入时会被恢复。删除只影响当前库，不引入墓碑；旧包仍可导入。此条替代地图 Notes 原先的「已删故事不复活」。
- **数据与文件顺序**：先删 DB：`stories` 行删除，`story_illustrations` 由外键级联删除（`src/main/db/migrations.ts:39-47`）；成功后调用现有 `illustrationStore.deleteFinal(storyId)` 删除 `<userData>/illustrations/<storyId>/`。`deleteFinal` 已幂等；文件清理失败只记日志、不向用户报错，启动孤儿清扫兜底。DB 删除失败则故事与文件都保留，界面显示错误，不产生半删状态。
- **边界**：删除最后一篇→现有 `empty-library` 空态；标签筛选下删到无结果→现有 `empty-filter` 空态；书架是唯一入口，阅读/打印/创作视图不并发存在（App 单视图状态），无需额外互斥；同名故事用日期＋字数区分；生成中的会话不产生故事行，不受影响。
- **契约变更（供 /to-spec）**：新增第 16 个 IPC 通道 `story:delete`（入参 `StoryIdInput`，出参 void），同步 preload 白名单与 `IpcInvokeMap`/validator/handler；`StoryService` 增加 `deleteStory`（core，调用 repository + illustrationStore）；`StoryRepository` 端口增加 `deleteStory(storyId)`。`src/core/contracts/ipc.ts` 原「15 个通道、不得新增」注释需随 spec 更新为 16。
- **验收**：DB 中故事行与插图行消失；插图目录消失（失败则下次启动清扫）；书架卡片、计数、空态正确；DB 失败时故事仍在且有错误提示；`deleteFinal` 幂等；导入旧包恢复已删故事；新增仓储删除/级联测试与 E2E 删除流程。
- **测试落点建议**：仓储单测（删除＋级联）、`illustration-store` 的 `deleteFinal` 已有测试、IPC handler/validator、E2E（删除确认→卡片消失→导出不含该篇→导入旧包恢复）。