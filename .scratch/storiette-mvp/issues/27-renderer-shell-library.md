# 27 渲染层外壳与书架

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 26、25
Spec: [spec.md](../spec.md) §7.1、§7.2
Phase: P4 界面

## 目标

实现「书架中枢」外壳与书架首页：无侧栏/顶栏、浮动「写新故事」、右上「设置」；故事卡片五字段、25 标签筛选、两种空状态、按时间倒序。它是四个视图的导航与共享状态宿主。

## 范围

**做**

- `src/renderer/src/App.tsx`：
  - 视图状态：`library` / `studio` / `reader` / `settings`；选中 `storyId`；`libraryVersion` 版本号。
  - 无路由库；切换由 React 状态完成；阅读器/创作台为全屏模式并带返回路径。
  - 导入成功后 bump `libraryVersion`；生成完成/换一篇后同样触发书架重取。
- 书架视图：
  - 顶部 25 个主题标签 chips，固定展示、可横向换行；选中一个即筛选，无选中即全部；再次点击取消。
  - 卡片五字段：4:3 封面缩略图（最小 `scene_index`）、标题、主题标签、字数、生成日期。
  - 按 `created_at` 从新到旧（后端已排序，前端不重排）。
  - 点击卡片进入阅读器；右下浮动「＋ 写新故事」；右上「设置」。
  - 两种空状态：
    - 故事库为空：明确文案 +「写第一篇故事」；
    - 筛选无结果：专门文案 +「清除筛选」。
  - 加载/错误状态：DB 错误显示中文提示与重试；不白屏。
  - 封面/图片 URL 来自 `StorySummary.coverUrl`（`storiette-image://`），不拼接绝对路径。
- 响应式：最小窗口 880×600 下可用；卡片栅格随宽度调整；浮动按钮不遮挡内容。
- 样式：Tailwind 负责布局与常规组件；阅读器/打印的排版 CSS 不在本票。
- 共享 IPC 辅助：复用 11 的 `src/renderer/src/lib/ipc.ts` `call()` 解包 `IpcResult<T>`，失败时抛本地 `ServiceError`（code/message/details）；不要每个视图各自判断 envelope。
- 不引入路由/状态库/i18n/组件库；文案硬编码简体中文。
- 测试：E2E 在 31；本票至少用真实 IPC 做手动冒烟，无渲染层单测层（spec）。

**不做**

- 不做创作台/阅读器/设置页内容（28–30），只留导航入口。
- 不做删除/编辑/搜索/分页/批量管理（Out of Scope）。
- 不做打印视图（24）。
- 不在前端本地筛选：标签筛选调用 `story:list({tag})`，由 SQL 完成。

## 本票决定（推荐方案）

1. **App 持有导航状态**：无全局状态库（DT13）；`libraryVersion` 是刷新信号，不把故事列表提升到 App（各视图自己拉取）。
2. **筛选走 IPC**：选中标签重新调用 `list`，不缓存全量后前端过滤；符合 spec「筛选由 SQLite JSON1」。
3. **空状态区分数据源**：`list()` 返回空且无筛选 → 库空；有筛选 → 筛选空；不要用同一个文案。
4. **卡片日期**：用 core 的 `formatLocalDate(createdAt)`；不直接 `toLocaleDateString`。
5. **图片 URL**：只消费后端 URL；不在前端拼 `storiette-image://`（避免形状漂移）。
6. **加载中**：保留上一屏或骨架；筛选切换时不清空成空白，避免闪烁。

## 实施要点

- 视图切换：
  - `library` → `studio`：点击浮动按钮；
  - `library` → `reader`：点击卡片，带 storyId；
  - `library` → `settings`：右上；
  - 子视图返回：阅读器/设置返回书架；创作台离开需确认（28）。
- 书架数据加载：`useEffect` 依赖 `[libraryVersion, selectedTag]`；调用 `window.storiette.list({ tag: selectedTag ?? undefined })`。
- 标签 chips 顺序固定按 25 标签库（与 14 的常量一致）；可只显示标签文本，不显示计数。
- 卡片标签显示：主标签 + 辅标签；样式区分主/辅；不要只显示主标签。
- 字数显示按 `wordCount`；日期显示 `YYYY-MM-DD`。
- 封面 4:3：`aspect-ratio: 4/3`；`object-fit: cover`；无图时占位（理论上成品至少 1 图）。
- 错误处理：`E_DB` → 「故事库读取失败」+ 重试按钮；不展示堆栈。
- 空状态 CTA 分别进入创作台 / 清除筛选。
- 响应式断点按 spec §7.1：插图槽 ≤720px 单列、预览两栏 ≤760px 堆叠（后两者在 28/29，但共享布局变量可在此定义）。

## 验收标准

- [ ] 应用启动直接进入书架；无侧栏/顶栏；右上设置、右下浮动「写新故事」可见。
- [ ] 卡片五字段齐全；封面取最小 scene_index；日期 `YYYY-MM-DD`；按生成时间倒序。
- [ ] 25 个标签 chips 固定展示、可换行；选中一个筛选；主标签或辅标签命中都显示；再次点击取消。
- [ ] 库为空显示「写第一篇故事」并进入创作台；筛选无结果显示「清除筛选」并恢复全部。
- [ ] 点击卡片进入阅读器（带 storyId）；返回书架正常。
- [ ] 加载失败显示中文错误与重试，不白屏；不展示堆栈/绝对路径。
- [ ] 880×600 下布局可用，浮动按钮不遮挡卡片。
- [ ] 设置页导入成功后书架自动重取（`libraryVersion` bump）；生成完成/换一篇后同样刷新。
- [ ] 前端不发送任意路径；筛选只通过 `story:list`。
- [ ] 无路由器/状态库/i18n/组件库依赖。

## 测试映射

- spec 覆盖 §7.1 外壳与响应式、§7.2 书架；E2E 路径 1/4 在 31。
- 图片 URL 实际加载在 31 验证；本票不重复协议测试。

## 工件引用

- [spec.md](../spec.md) §7.1、§7.2
- [04 界面原型](../prototypes/04-ui-ia/index.html)
- [04 交互笔记](../prototypes/04-ui-ia/interaction-notes.md)
- [07 阅读器规格](../prototypes/07-typography/spec-notes.md)（配色可与阅读器共享）

## 风险

- 25 标签常量若与 14 不一致，会出现筛选得到空结果的假象；从 `core/rules/tags` 导入，不另建表。
- 筛选空态与库空态容易混淆；必须有两条不同文案与动作。
- `libraryVersion` 若只在一个入口 bump，导入/生成后书架会过期；所有变更入口统一调用。
- 卡片封面依赖协议；若 25 未完成，先显示占位，不拼 `file://`。

## Comments

- Date: 2026-12-03
- Merge: `26f40a7`
- 验证：书架冒烟（启动即书架、25 chips、两种空态、设置/浮动入口、880×600 无横向溢出）+ 738 单测 / 构建。
- 说明：定义下游稳定 props 接缝（Studio/Reader/Settings），28–30 仅改各自视图；标签 chips 从 `@core/rules/tags` 导入。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
