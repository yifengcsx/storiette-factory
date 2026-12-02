# 32 E2E 失败路径、导入导出与安全/数据边界

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 31
Spec: [spec.md](../spec.md) Testing Decisions 覆盖 E/I、E2E 路径 7–8、Further Notes 闸门 4/5
Phase: P5 验收

## 目标

补齐端到端失败与边界验收：导出/导入、坏包/高版本/损坏篇、生成失败与插图跳过、取消/退出清理、密钥零泄露、图片协议越界、单实例、启动清扫、DB 失败不重建、打印取消。自动化仍不调用真实 AI。

## 范围

**做**

- E2E 路径 7：导出/导入。
  - 生成 2 篇故事 → 设置页导出 ZIP（保存框桩到临时路径）→ 检查 ZIP 含 `manifest.json` 与全部插图；不含设置/密钥。
  - 新 profile（新临时 userData）导入 → `imported` 计数正确；书架出现故事；重复导入 → 全部 skipped，不覆盖。
  - 坏 manifest：删 `manifest.json` 或写非法 JSON → 整包拒绝 `E_IMPORT_FORMAT`，书架不变。
  - 高版本：`format_version: 2` → `E_IMPORT_VERSION`。
  - 损坏篇：一篇缺必需字段/缺图 → 该篇 failed，其他篇 imported；warnings 有原因。
  - 字数重算：manifest 写 999，导入后卡片字数为实际 CJK 计数。
  - 导入不触碰设置/密钥；导入后书架自动刷新。
- E2E 路径 8：失败与恢复。
  - 文本 stub 连续返回不可修复校验失败 → 失败态阶段「校验」；重试/修改灵感可用；无故事行。
  - 文本 HTTP 失败 → 失败态阶段「文本」；图像 stub 零调用。
  - 图片连续失败：第一次失败显示重试；第二次失败后出现跳过；最后一张未决且无 ready 时不显示跳过。
  - 取消：生成中返回书架 → 确认 → 取消；无故事行、临时目录清理、busy 释放（可再次生成）。
  - 输出/日志/错误详情零密钥：用假 key 走设置/生成/导出，grep 导出文件、日志文件、错误提示零命中。
- 安全/数据边界：
  - 图片协议：合法封面加载；`../`、`%2e%2e`、绝对路径、缺失文件 404；渲染进程无绝对路径。
  - 单实例：启动第二个实例，第一窗口聚焦，无第二窗口；并发写库不发生（至少断言进程数/窗口数）。
  - 启动清扫：预先在临时 userData 放 `tmp/generations/junk` 与 `illustrations/orphan/0.png`，启动后两者被清；有故事行的插图目录保留。
  - DB 失败不自动重建：由 17 的打开/迁移失败测试与 26 的注入式装配测试覆盖；本票复核日志与「未生成新库」，不强行在 E2E 造损坏库。
  - sandbox/contextIsolation/nodeIntegration 配置：渲染进程无法 `require`；页面无 `ipcRenderer`。
  - 打印取消：系统打印取消不报错；PDF 保存取消不写文件。
- 测试实现：
  - 复用 31 的 stub、对话框桩、临时 userData、PDF 工具。
  - ZIP 检查用 `yauzl` 或 Node `unzip` 读条目；不依赖系统解压命令。
  - 日志零泄露：读取 `<userData>/logs/main.log` 与导出 ZIP 全部文本条目，grep 假 key/`Authorization`/`enc:v1:`。
- 产出：测试代码 + 一份简短 `## Comments` 结果记录（通过项、未自动化项、人工项）。

**不做**

- 不做真实 AI 冒烟（U4，人工）。
- 不做 macOS 系统打印「存储为 PDF」逐页人工对比（发布候选人工）。
- 不做像素级视觉回归。
- 不覆盖删除/编辑/搜索/分页（Out of Scope）。
- 不要求测试修复业务缺陷；发现缺陷记录并回到对应实现票。

## 本票决定（推荐方案）

1. **坏包用程序化生成**：测试内改 manifest/删条目，不提交坏 ZIP 二进制；可读性更好。
2. **新 profile 导入用独立 app 实例**：避免同一 userData 状态干扰；导出包路径传入。
3. **单实例测试用第二个 `electron` 进程**：同一 userData；断言第一窗口聚焦、第二进程退出/无窗口。若 Playwright 难以断言聚焦，至少断言窗口数 1 与第二进程退出。
4. **DB 失败路径归 17/26 的注入测试**：E2E 不造损坏库（会卡在错误对话框）；本票只复核「未生成新库」与日志。此项在结果里标注覆盖来源。
5. **日志零泄露**：假 key 用唯一字符串（如 `sk-test-canary-<uuid>`），在日志/导出/错误中 grep 零命中，并配阳性对照（日志确实存在该次事件）。
6. **清扫测试**：在 app 启动前预置目录；启动后等待窗口 + 一个短轮询，断言目录消失/保留；不依赖固定 sleep。
7. **人工项登记**：真实图像冒烟、系统打印逐页对比、字体回退检查不在本票自动化；在结果中列明。

## 实施要点

- 导出路径：`dialog.showSaveDialog` 桩返回 `tmp/e2e/export-<uuid>.zip`；导出完成后用 `yauzl` 遍历。
- 导入路径：`dialog.showOpenDialog` 桩返回导出 ZIP；新 app 实例的用户数据目录独立。
- 坏 manifest：
  - 复制导出 ZIP 到临时路径，用 `yauzl`/`yazl` 重打包，去掉 `manifest.json` 或写入 `{format_version:2}`；
  - 断言错误码与书架计数不变。
- 损坏篇：把某篇 `illustrations` 删空或删一张图片条目；断言该篇 failed、其他 imported。
- 失败路径 stub：
  - 文本 stub 根据请求次数返回两次非法 JSON/校验失败，然后按需成功；
  - 图像 stub 对指定 scene 连续返回 FAILED；
  - 断言 UI 按钮出现条件与 stub 调用次数。
- 取消与清扫：
  - 生成中取消后，检查 `<userData>/tmp/generations/` 为空；
  - 启动前预置孤儿目录，启动后检查删除；有故事行的目录用先导入一篇造出。
- 单实例：Playwright 启动第二个 Electron 进程需绕过测试框架的 app 管理；可用 `child_process.spawn(electron, ['.'], {env})`，等待退出/窗口；断言第一实例仍只有一个窗口。
- 日志零泄露：
  - 假 key 同时用于文本与图像设置；
  - 触发一次测试连接失败/成功、生成失败、导出；
  - 读取日志与导出包，`grep -F` 假 key、`Authorization`、`enc:v1:` 零命中；
  - 阳性对照：日志包含对应事件名（如 `settings.testText`），证明日志确实写入。
- 协议越界：通过 `page.evaluate(fetch('storiette-image://../library.db'))` 或直接构造 img src；断言失败/404；渲染进程拿不到绝对路径（检查 DOM/接口返回）。
- 打印取消：保存框桩返回 `canceled:true`；断言无新 PDF；系统打印桩返回取消，断言 UI 不显示错误。
- 未自动化项：
  - 真实图像冒烟（U4）；
  - macOS 系统打印「存储为 PDF」逐页对比（发布候选人工）；
  - 非 macOS 楷体回退（人工记录）。

## 验收标准

- [ ] 导出 ZIP 含 manifest + 全部插图；不含设置/密钥；默认文件名正确；取消不写文件。
- [ ] 新 profile 导入计数正确；书架刷新；重复导入全 skipped；不覆盖已有故事。
- [ ] 坏 manifest 整包拒绝；`format_version > 1` 拒绝；损坏篇只失败该篇并继续。
- [ ] 导入重算字数；标签/结局非当前枚举仍可导入；设置/密钥不受影响。
- [ ] 文本校验失败 → 失败态「校验」；HTTP 失败 →「文本」；图像零调用；无故事行。
- [ ] 插图连续失败：重试/跳过出现条件正确；最后一张无 ready 时 UI 不显示跳过。
- [ ] 取消：无故事行、临时目录清空、busy 释放、可再次生成。
- [ ] 日志/导出/错误详情假 key、Authorization、`enc:v1:` 零命中；阳性对照证明日志写入。
- [ ] 协议越界全部 404；合法封面可加载；渲染进程无绝对路径。
- [ ] 单实例：第二进程不产生第二窗口；第一窗口聚焦（或至少窗口数 1）。
- [ ] 启动清扫：tmp 与孤儿目录删除；有故事行目录保留；失败不阻塞启动。
- [ ] DB 失败不自动重建：由 17/26 测试覆盖并在结果中复核；本票不重复造损坏库。
- [ ] sandbox/contextIsolation/nodeIntegration 配置正确；渲染进程无 `require`/`ipcRenderer`。
- [ ] 打印取消：PDF 不写文件；系统打印取消不报错。
- [ ] 结果记录列出通过项、未自动化项、人工项；发现缺陷回对应实现票，不在测试里改期望求绿。

## 测试映射

- spec 覆盖 E 全部、I 全部、B 的失败/取消/跳过、D 的清扫/DB 失败、Further Notes 闸门 4/5。
- E2E 路径 7–8；人工项与 U4 关联。

## 工件引用

- [spec.md](../spec.md) Testing Decisions、E2E 冒烟路径、Further Notes 闸门
- [22 导入导出](22-library-archive-export-import.md)、[25 协议](25-image-protocol.md)、[26 IPC](26-ipc-preload-assembly.md)
- [31 E2E 基座](31-e2e-happy-path.md)

## 风险

- 单实例与第二个 Electron 进程在 Playwright 下可能难以稳定；若无法可靠自动化，降级为手动/集成脚本并明确登记，不伪造绿。
- DB 失败路径若没有可注入接缝，构造损坏文件可能触发其他错误；记录实际行为，不改生产代码仅为测试。
- 清扫/取消是异步的；用轮询等待条件，不用固定 sleep。
- 日志零泄露的 grep 可能因日志轮转而漏；先确认日志文件存在与事件阳性对照。
- 坏 ZIP 重打包要保留其他条目；只改目标条目，避免测试自身损坏导致误判。

## Comments

- Date: 2026-12-03
- Merge: `160c548`
- 验证：`npm run test:e2e` 25/25（路径 7/8 + 安全/数据边界）；导出导入、坏包/高版本/损坏篇、失败与取消、密钥 canary 零泄露（含日志阳性对照）、协议越界 404、单实例、启动清扫、打印取消。
- 登记缺陷：插图手动重试对 `retryDownload` 任意错误回退重提（重复计费）与并行场景共用全局最近 URL（插图错配）；已由 code-review 修复（`faf9429`）。
- 未自动化/人工：U4 真实图像冒烟；macOS 系统打印「存储为 PDF」逐页对比；非 macOS 字体回退。「最后一张未决且无 ready 时隐藏跳过」在 E2E 状态机不可达（跳过倒数第二张即触发失败），由 28 纯函数单测覆盖。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
