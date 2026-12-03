# 24 打印稿视图、打印弹层与 printToPDF/系统打印

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 12、16、23
Spec: [spec.md](../spec.md) §7.6、§8
Phase: P3 打印/主进程

## 目标

实现固定 A4 打印稿的视图与执行通道：`#print-root`、页眉/页脚、拼音可选、插图不跨页；打印弹层只有「保留拼音」+「系统打印 / 导出 PDF」；两个通道共用同一窗口、同一 DOM、同一 CSS。前提是 12 号探针已通过。

## 范围

**做**

- `src/renderer/src/print/`：
  - `PrintRoot.tsx`：接收 `PrintDocument`（23 产出），渲染题头、元信息、正文段落、插图、`— 完 —`。
  - `print.css`：`@page`、字体、行高、页眉/页脚、拼音、插图、分页规则；设计令牌按 09/spec。
  - `PrintDialog.tsx`：入口弹层；只有「保留拼音」开关 +「系统打印」/「导出 PDF」两个动作；默认拼音跟随 `reader.pinyinVisible`；不新增持久化键。
  - `usePrint.ts`：把 `PrintDocument` 挂到 `#print-root`、等待 `document.fonts.ready` 与全部插图 `decode()`、调用 `window.storiette.printRun`、结束后卸载并关闭弹层。
- `src/main/print/print-runner.ts`：
  - `printToPdf(win, outPath)`：`printToPDF({ pageSize:'A4', preferCSSPageSize:true, printBackground:true, margins:{top:0,bottom:0,left:0,right:0} })`；`displayHeaderFooter` 默认 false。
  - `printSystem(win)`：`print({ silent:false, printBackground:true, pageSize:'A4', scaleFactor:100, margins:{marginType:'none'} })`；不设置 header/footer。
  - 取消（系统对话框/保存框）返回 `cancelled`；真实失败 → `E_PRINT_IO`。
  - PDF 保存框建议文件名「小故事工坊-<标题>.pdf」；非法字符 `\/:*?"<>|` 替换为 `_`（纯函数）。
- 版式（按 spec §8.1 / 09）：
  - A4 纵向、上下 18 mm / 左右 20 mm；不做封面页、不设作者栏；
  - 首页题头：品牌 8pt、标题 23pt 楷体居中、元信息 8.4pt（年龄带 · 主题标签 · 字数 · 生成于 YYYY-MM-DD）；
  - 第 2 页起页眉：左《标题》、右「小故事工坊」，8pt `#7A7468`；`@page :first` 隐藏；
  - 页脚居中「第 N 页 / 共 M 页」，8pt，含首页；
  - 正文楷体 12pt / 行高 1.9 / 行宽 120 mm / 首行缩进 2em / 段距 1em / 左对齐 / `line-break: strict`；禁用 justify；
  - 拼音可选：`rt` 55%（6.6pt）、PingFang SC、`#6E685C`、左侧 0.18em；关闭 `display:none`；
  - 插图满行宽 120 mm（4:3 → 90 mm 高），方角、无描边、无阴影、无图注，`break-inside: avoid`，不裁切/不缩放；
  - 自然分页、孤寡各 2、标题块 `break-after: avoid`、「— 完 —」8.4pt 居中、字距 .3em、跟随末段；
  - 打印始终浅色（白底 / `#2E2A24` 正文），忽略夜间模式。
- 页眉标题注入：
  - 由打印视图把字面量注入 `@page` margin box；CSS 字符串转义 `\`、`"`、换行；
  - 不使用 `string-set`/`string()`（Chromium 156 不支持）；
  - 标题超过 20 个 Unicode 码点时截断为前 19 字符 +「…」；首页标题全文不截断。
- 打印前所有插图 `decode()` 成功；任一失败中止并返回 `E_PRINT_IO`，不静默缺图。
- 测试：
  - 纯函数：文件名清洗、标题截断、CSS 转义；
  - 集成：用 fixture `PrintDocument` 打开打印根，`printToPDF` 出 2 页 PDF，断言页尺寸、页眉/页脚文本、图片块完整、拼音开关两侧；
  - 完整 UI 链路在 31。

**不做**

- 不生成 `PrintDocument`（23）；不做故事库/设置写入；不做应用内独立预览页。
- 不实现页码范围/份数/双面 UI；交给系统打印对话框。
- 不新增持久化键；不把拼音写入数据库或导出包。
- 不实现 12 号探针；若 12 未通过，本票不得开工。

## 本票决定（推荐方案）

1. **打印根是 portal**：`#print-root` 挂在 `document.body`，`@media print` 隐藏应用 UI 与弹层，只显示打印根。
2. **两个通道共用 DOM/CSS**：系统打印与导出 PDF 只在主进程最后一步不同；renderer 不区分。
3. **等待就绪再调用**：`document.fonts.ready` + 所有插图 `decode()` 成功后调用 `printRun`；失败即中止并清理。
4. **标题截断 19+…**：按 Unicode 码点，不用 `String.length`（emoji/代理对）；首页不截断。
5. **文件名清洗纯函数**：非法字符替换为 `_`；空标题回退「未命名」；不在票里决定保存框初始目录（系统默认）。
6. **打印不写库**：不调用 `settings:update`；「保留拼音」只是本次参数。
7. **主进程 runner 不注册 IPC**：26 号票注册 `print:run` handler；本票只提供可调用类。`PrintDialog`/`usePrint` 按 11 的 `window.storiette` 类型实现，运行时接线在 26，完整 UI 链路在 31；本票验收用 fixture 直接驱动打印根与 runner，不依赖 26。

## 实施要点

- `PrintDocument` 来自 23：`blocks` 已是段落/插图交错顺序；打印视图按 blocks 顺序渲染，不再自己按锚点排序。
- `meta.createdAt` 是 ISO UTC；打印视图用 core 日期函数格式化本地日期。
- 拼音：用 16 的注音器逐段重算；`includePinyin=false` 时统一用 CSS `rt{display:none}` 隐藏，不切换渲染分支；必须保证 PDF 文本零拼音。
- 打印根样式需在顶层样式表中定义 `@page`；不要在 scoped 组件样式里定义。
- 页眉注入：在打印根内插入 `<style>`，内容包含 `@page { @top-left { content: "..." } ... }`；标题转义后拼入；`@page :first { @top-left { content: none } ... }`。
- `printToPDF` 输出路径由 26 的保存框提供；本票 runner 接收路径，不自己弹框。
- 系统打印的 `print()` 回调：`success=false` 且 `failureReason === 'cancelled'` → 返回 `cancelled`；其他 failureReason → `E_PRINT_IO`。实现需按 Electron 45.5.0 的 API 实测并记录。
- 打印前图片 `decode()`：用 `Promise.all`；任一 reject 即中止；不要输出缺图 PDF。
- 打印根卸载：成功/取消/失败都要移除；避免污染后续 UI。
- 打印时禁止触发第二次打印：`usePrint` 内部有 in-flight 标志；弹层按钮禁用。

## 验收标准

- [ ] 弹层只有「保留拼音」+「系统打印」/「导出 PDF」；默认拼音跟随 `reader.pinyinVisible`；取消关闭不打印。
- [ ] `#print-root` 在打印时挂载、打印后移除；应用 UI 在打印媒体中隐藏。
- [ ] 首页题头/元信息/「— 完 —」正确；第 2 页起页眉；首页无页眉；页脚「第 N 页 / 共 M 页」含首页。
- [ ] 页尺寸 A4 595×842 pt（±1）；页数由内容自然决定；拼音开关可能改变页数，两种都合法。
- [ ] 标题 >20 码点截断为 19+…；首页全文；CSS 转义 `\`、`"`、换行后不破坏样式。
- [ ] 插图满行宽 120 mm、4:3、不跨页、不裁切、不缩放；放不下整张推移。
- [ ] 拼音 12pt/1.9 不压行；关闭时 PDF 文本零拼音命中（与 31 的 E2E 断言一致）。
- [ ] 打印始终浅色，夜间模式不影响。
- [ ] 导出 PDF：保存框建议名「小故事工坊-<标题>.pdf」；非法字符替换；取消返回 `cancelled` 且不写文件；真实失败 `E_PRINT_IO`。
- [ ] 系统打印：参数为 A4/100%/背景图形开/无边距；不设置页眉页脚模板；取消不报错。
- [ ] 图片 decode 失败中止并 `E_PRINT_IO`，不生成缺图 PDF。
- [ ] 打印不写故事库、不改设置；失败故事不可打印（23 的 `E_NOT_FOUND`，26 透传）。
- [ ] 12 号探针通过；若未通过，本票不得标记完成。

## 测试映射

- spec 覆盖 H：buildPrintDocument 已在 23 测；本票覆盖视图/CSS/PDF 通道/取消/图片完整性。
- §8.3 的 PDF 断言、§7.6 的弹层与入口语义；完整 UI 在 31。

## 工件引用

- [09 打印规格](../prototypes/09-print/spec-notes.md)
- [09 打印样张](../prototypes/09-print/index.html)
- [07 阅读器规格](../prototypes/07-typography/spec-notes.md)（拼音 rt）
- [spec.md](../spec.md) §7.6、§8

## 风险

- Chromium 156 的 `@page` margin box 能力由 12 验证；本票不得假设。
- 系统打印取消/失败在 Electron 回调里可能不可区分；实现需查 API 并记录取舍，不能把失败静默当成功。
- 标题注入 CSS 的转义不完整会导致样式破坏；必须用纯函数并测试所有特殊字符。
- 系统打印只保证对话框默认设置（A4 / 100% / 背景图形开）下的一致性；用户手动改纸张、缩放或边距属于显式覆盖，不在本票修复。
- 字体缺失导致断行/页数变化；这是已知限制，不在本票修复（spec §8.3）。

## Comments

- Date: 2026-12-03
- Merge: `bbfa486`
- 验证：真实 Electron `printToPDF` + pdfjs 24/24（页尺寸 594.96×841.92pt、首页无页眉、第 2 页页眉、逐页页脚、插图单页完整、拼音开关 4/3 页与零命中）；文件名清洗/标题截断/CSS 转义纯函数。
- 说明：PrintDialog 样式落在 `reader.css` 并提供跨视图变量回退；code-review 按 DT18 删除本票新增的渲染层组件测试层（`PrintRoot.test.tsx` / `PrintDialog.test.tsx`），保留纯函数测试与真实 PDF 探针（`faf9429`）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
