# 09 打印稿规格（A4 单篇）

Type: grilling
Status: resolved
Blocked by: 07

## Question

把 A4 单篇打印稿的规格定死，供 printToPDF 与系统打印两种通道共用。

需要定夺：

1. **页面规格**：A4、页边距、页眉（标题/作者/日期）、页码；封面页是否要。
2. **正文排版**：打印字号/行距与阅读器三档的关系（固定打印规格还是沿用当前档位）；拼音是否保留（可选开关）与打印时 ruby 样式。
3. **插图打印**：尺寸与分页规则（避免把插图切两半）；图注处理。
4. **分页算法**：是否接受故事自然分页，或需要"章首不留寡行"等规则。
5. **打印通道差异**：printToPDF（导出 PDF）与系统打印对话框的输出一致性验证方法。

## 产出

打印稿规格表 + 一份基于票 07 样张的打印预览样张（HTML `@media print`），存档 `.scratch/storiette-mvp/prototypes/09-print/`。

## Answer

（2026-12-02，grilling + domain-modeling。**按用户授权采用推荐方案**：下面 D1–D16 均为 PM 按推荐答案决定并记录；经逐项审查，**没有必须由用户本人拍板的问题**。影响面较大的默认项列在 §8，供用户知悉，可随时推翻重开本票。）

**拷问路径**（两轮收敛，均按推荐答案自答）：
- 第一轮「页面与正文」：纸张/边距、封面与作者、页眉与日期、打印字号与阅读器三档的关系、拼音开关与 ruby 打印样式。
- 第二轮「插图、分页与通道」：插图尺寸与切分、图注、孤寡行与末段、printToPDF 与系统打印的共用方式及一致性验证。
两轮之后没有冒出新前沿问题；事实类问题（Chromium 的 `@page` 能力、printToPDF 选项）已在本地用 Edge 158 headless 实测，不等同于用户决策。

### 0. 决议速览

| # | 主题 | 决定 |
|---|---|---|
| D1 | 页面 | A4 纵向；上下 18mm / 左右 20mm；无封面页 |
| D2 | 题头/页眉/页脚 | 首页题头（品牌 + 标题 + 元信息含日期）；第 2 页起页眉左《标题》右「小故事工坊」；页脚「第 N 页 / 共 M 页」；**无作者栏** |
| D3 | 打印排版 | 固定打印级：楷体 12pt / 行高 1.9 / 行宽 120mm / 首行缩进 2em / 段距 1em / 左对齐；不跟随阅读器 21/24/28px，打印始终浅色 |
| D4 | 拼音 | 可选；`rt` 55%（6.6pt）、PingFang SC、左侧 0.18em；关闭即 `display:none`；打印弹层「保留拼音」默认跟随 `reader.pinyinVisible`，不新增持久化 |
| D5 | 插图 | 满行宽 120mm（4:3 → 90mm 高）；无图注、方角、无描边阴影；`break-inside: avoid`，放不下整张推移，不裁切不缩放 |
| D6 | 分页 | 自然分页，无强制分页符；孤寡行各 2；标题块 `break-after: avoid`；「— 完 —」`break-before: avoid` 跟随末段 |
| D7 | 打印 DOM | 单窗口：发起打印的窗口把 `#print-root` portal 到 `document.body`，屏幕隐藏、打印可见；两个通道打印**同一 webContents / 同一 DOM / 同一 CSS** |
| D8 | 打印 IPC | 新增 `print:run`（`{mode:'system'\|'pdf'}`），白名单 14 → 15；新增错误码 `E_PRINT_IO`；不新增打印窗口 |
| D9 | printToPDF | `pageSize:'A4'` + `preferCSSPageSize:true` + `printBackground:true` + `margins` 全 0；主进程保存框；默认文件名「小故事工坊-<标题>.pdf」 |
| D10 | 系统打印 | `print({silent:false, printBackground:true, pageSize:'A4', scaleFactor:100, margins:{marginType:'none'}})`；不设 `header`/`footer`；只保证对话框默认设置下的一致性 |
| D11 | 一致性验证 | 同 DOM/CSS 是结构性保证；自动化核对导出 PDF（页数/页尺寸/文本/拼音开关），真机用「系统打印 → 存储为 PDF」与导出 PDF 逐页对比；Electron 156 复验 `@page` 能力 |
| D12 | 打印数据 | 复用 `PrintDocument`；`meta` 增加 `createdAt`（08 契约增量）；拼音由打印视图用 core 注音器重算，不落库、不过 IPC；插图用 `storiette-image://` URL |
| D13 | 入口与弹层 | 阅读器工具栏 + 创作台成品预览；弹层只含「保留拼音」+「系统打印」/「导出 PDF」；无独立应用内预览页 |
| D14 | 错误 | 取消不是错误（`status:'cancelled'`）；参数不合法 `E_INVALID_INPUT`；打印/写盘失败 `E_PRINT_IO`；打印不写故事库 |
| D15 | 范围 | 单篇打印；不做汇编/批量、不做图片压缩、不内置字体、不做页码范围/份数 UI（份数/双面交给系统对话框） |
| D16 | 已知限制 | Chromium 156 需复验页眉/页码能力；非 macOS 字体回退；系统对话框可被用户改写；保留拼音的 PDF 复制文本会混入拼音 |

### 1. 页面规格（D1–D2）

| 项 | 规格 |
|---|---|
| 纸张 | A4 纵向 210×297mm |
| 页边距 | 上下 18mm / 左右 20mm（`@page`，绝对单位） |
| 封面 | **不做**。首页即题头 + 正文；单篇通常 2–4 页，封面会额外耗纸且无新信息 |
| 作者 | **不设**。应用是单用户本地形态，没有作者身份；不虚构字段 |
| 题头（首页） | 品牌行「小故事工坊」8pt（字距 .3em）→ 标题 23pt（楷体、居中，≈正文 ×1.9）→ 元信息 8.4pt：「年龄带 · 主题标签 · 字数 · 生成于 YYYY-MM-DD」 |
| 页眉（第 2 页起） | 左《故事标题》、右「小故事工坊」，8pt `#7A7468`；首页用 `@page :first` 隐藏 |
| 页脚 | 居中「第 N 页 / 共 M 页」，8pt，含首页 |
| 日期 | 只出现在首页元信息，按本机时区格式化 `createdAt`；不在页眉重复 |

标题由打印视图**注入字面量**到 `@page` margin box（CSS 字符串转义 `\`、`"`、换行；动态 appendChild 的 `@page` 规则已在 Edge 158 实测生效）；Chromium 158 实测不支持 `string-set` / `string()`（156 未测，实现期不得依赖）。06 的「title ≤15 字」只是软提示、不硬保证；页眉标题超过 20 字时由打印视图截断为前 19 字 +「…」（首页标题全文不截断）。

### 2. 正文排版（D3–D4）

- **打印是独立版式，不是阅读器的截图**：固定 12pt / 行高 1.9 / 行宽 120mm；阅读器的小/中/大（21/24/28px）只影响屏幕，打印不跟随；夜间模式不影响打印（始终白底 `#2E2A24`）。
- 为什么 12pt：A4 物理尺寸下，120mm 行宽约 26–30 汉字/行（带拼音约 22–26），与阅读器 560px 的 20–24 字/行同量级；比阅读器小是纸面阅读距离更远的合理结果。12pt 也让 381 字样张 + 2 图稳定落在 2 页。
- 首行缩进 2em（借 07 的 A 方向）；段距 1em（比阅读器 1.4em 收紧以省纸）；`text-align: left`、`line-break: strict`；**禁用 `text-align: justify`**（02 实测：逐字 ruby 下会被拉出巨大字距）。
- 拼音：逐字 `<ruby>` + 词组 `span.word`（沿用 07）；打印 `rt` 55%＝6.6pt，PingFang SC，颜色 `#6E685C`，左侧 0.18em 间距。关闭时 `rt{display:none}`（02 实测 PDF 中拼音字符串完全消失）；行高 1.9，样张 PDF 中拼音不压行、不与上行碰撞（02 的零回流阈值 1.7 是 18–20px 实测，12pt 打印尺寸以样张目检与实现期复验为准）。
- 拼音来源：打印视图用 core 的纯函数注音器重算（与阅读器同一个 `PinyinAnnotator`）；`PrintDocument.includePinyin` 只是开关回显。拼音不持久化、不过 IPC、不进导出包（02/08）。这也回答 08 依赖清单里的 `PinyinAnnotator`：本票定为渲染层共享的纯函数（阅读器/打印视图直接调用），StoryService 不因打印而注入它；`PrintDocument` 载荷形状不变。
- 字体：Kaiti SC → KaiTi → STKaiti → Noto Serif CJK SC；拼音/页眉/页脚 PingFang SC 系。v1 不内置字体（07 已定）。
- 结束标记「— 完 —」：8.4pt、居中、字距 .3em、`break-before: avoid`，跟随末段，不单独落页。

### 3. 插图打印（D5）

- 尺寸：满行宽 120mm；4:3 原图（2048×1536）→ 90mm 高；上下留白 1.2em。两图合计 180mm，是 2 页样张的主要高度来源。
- 样式：方角（打印不用屏幕的 10px 圆角）、无描边、无阴影、无图注（07：图注不加）。方角是为了纸面边界自然，不是新增内容决策。
- 分页：`figure{break-inside:avoid}`；剩余空间放不下整张时，整张推移到下一页，允许该页底部留白；**不缩放、不裁切、不拆分**。
- 图片 URL：`storiette-image://<storyId>/<file>`（08 D12），打印视图不接收绝对路径。打印前等待所有 `<img>` `decode()` 完成。

### 4. 分页算法（D6）

- 自然分页：不做「每张插图一页」「每章起新页」等强制断页；故事没有章节。
- 规则：
  1. `p { orphans: 2; widows: 2 }`：段首/段尾各至少 2 行（Chromium 158 实测：同一填充下 1/1 会留 1 行跨页，2/2 会把整段推走）。
  2. 插图 `break-inside: avoid`：整张不跨页（80mm 高块实测整体推移）。
  3. 标题块 `break-after: avoid`：题头不与正文拆开。
  4. 结束标记 `break-before: avoid`：不单独落页（实测有/无该规则的对照）。
- 拼音开关会改变断行，因而可能改变页数；两种结果都合法，不承诺「拼音开关页数不变」。
- 页数示例：票 07 的 381 字样文 + 2 图，拼音开/关均为 A4 2 页（Edge 158 实测）。其他故事由内容自然决定，不写死。

### 5. 打印通道与 IPC（D7–D10、D12–D14）

#### 打印 DOM（单窗口）

- 阅读器与创作台成品预览共用一个打印弹层：`[保留拼音] [系统打印] [导出 PDF]`（04）。
- 点任一动作时，当前窗口把 `#print-root` portal 到 `document.body`，内容来自 `story:build-print-document`（08）；屏幕 `display:none`，`@media print` 时只显示 `#print-root`，隐藏应用 UI 与弹层。
- 构建后等待 `document.fonts.ready` 与所有插图 `decode()`，再进入打印态；打印结束后移除 `#print-root` 并关闭弹层。
- 两个通道都打印发起窗口的 webContents，因此共享同一份 DOM 与 CSS；不存在「PDF 一套、系统打印另一套」的版式分叉。

#### IPC 增量（对 08）

| 通道 | 方式 | 入参 | 出参 | 错误 |
|---|---|---|---|---|
| `print:run` | invoke | `{ mode: 'system' \| 'pdf'; suggestedFileName?: string }` | `{status:'cancelled'} \| {status:'done', filePath?}` | `E_INVALID_INPUT`、`E_PRINT_IO` |

- 白名单 14 → 15；错误表新增 `E_PRINT_IO`（打印任务失败/PDF 写盘失败）。取消（用户在系统对话框或保存框点取消）返回 `cancelled`，不是错误。`suggestedFileName` 仅 pdf 模式使用，main 只接受纯文件名（拒绝路径分隔符），缺省「小故事工坊.pdf」。
- `PrintDocument.meta` 增加 `createdAt: string`（ISO 8601；打印视图格式化成本地日期）。其余字段沿用 08；不新增故事表字段。
- 打印不写故事库、不改设置、不消耗 AI 调用；失败故事不可打印（`E_NOT_FOUND` 来自 `buildPrintDocument`）。

#### printToPDF（导出 PDF）

```ts
webContents.printToPDF({
  pageSize: 'A4',
  preferCSSPageSize: true,
  printBackground: true,
  margins: { top: 0, bottom: 0, left: 0, right: 0 },
})
```

- `preferCSSPageSize: true` + `@page{size:A4}` 保证 1:1 不被缩放（02 实测）；`margins` 全 0 让 CSS `@page` 边距成为唯一版式来源（`printToPDF` 默认约 1cm，必须显式覆盖）。
- `displayHeaderFooter` 保持默认 false：页眉/页脚由 CSS margin box 生成，不使用 Chromium 的 headerTemplate/footerTemplate，避免双份。
- 主进程先弹保存框；取消 → `cancelled`。默认文件名「小故事工坊-<标题>.pdf」，非法字符 `\/:*?"<>|` 替换为 `_`。写盘失败 → `E_PRINT_IO`。

#### 系统打印

```ts
webContents.print({
  silent: false,
  printBackground: true,
  pageSize: 'A4',
  scaleFactor: 100,
  margins: { marginType: 'none' },
}, (success, failureReason) => { /* ... */ })
```

- 不设置 `header`/`footer`（Electron 的页眉/页脚文本会与 CSS 页眉重复）。
- 系统对话框默认 A4 / 100% / 背景图形开；用户手动改纸张、缩放、边距属于**显式覆盖**，不在一致性保证内。
- `failureReason` 为 "Print job canceled" → `cancelled`；其余失败 → `E_PRINT_IO`。份数/双面/页码范围交给系统对话框，v1 不自建这些 UI。

### 6. 打印通道一致性验证（D11）

**结构性保证**：两个通道打印同一窗口、同一 `#print-root`、同一 CSS；差异只在 Chromium 打印管线的最后一步。

**自动化（Playwright-Electron，实现期）**：
1. 固定夹具故事（标题/段落/2 图）→ 打开阅读器 → 保留拼音开 → mock 保存框到临时路径 → 触发 `print:run('pdf')`。
2. 断言 PDF：页尺寸 595×842pt（A4，允许 ±1pt 取整）、页数与夹具基线一致、文本含标题/页眉/页脚「第 1 页 / 共 N 页」、拼音开时含 `xuě`、关时零命中。
3. 关闭拼音重跑，断言拼音消失且 PDF 仍可生成；断言 `print:run` 在保存框取消时返回 `cancelled` 且不写文件。
4. 在 Electron 45.5.0（Chromium 156）内复跑一次 `@page` margin box + `counter(pages)` 探针；失败即回开本票，不得静默降级。

**真机手动（macOS，每个发布候选一次）**：
1. 系统打印 → 在系统对话框选「存储为 PDF」→ 得到第二份 PDF。
2. 与导出的 PDF 对比：页数、页尺寸、页眉/页脚文字、每页首行与末行、插图所在页与完整性、四边留白。
3. 允许的差异：图片重编码/文件体积、字体子集化；不允许：页数、断行位置、插图被切、页眉/页脚缺失、边距明显不同。
4. 若系统打印多出边距或缩放：调整 `print()` 的 margins/custom（px）直到与导出 PDF 对齐；CSS 仍是唯一版式来源，改动只允许发生在通道参数。

### 7. 与 02/04/06/07/08 的对齐与已知限制

- **02**：`@page{size:A4}` + `preferCSSPageSize:true`；拼音是真实 PDF 文本；`rt{display:none}` 从 PDF 消失；打印沿用 1.9 行高（02 的 1.7 零回流阈值为 18–20px 实测，12pt 需实现期复验）；不用 justify。儿化/空拼音/词组覆盖属于注音器职责（02），打印只消费。
- **04**：打印弹层「保留拼音」、系统打印/导出 PDF 两个动作、阅读器与成品预览入口照旧；本票只补版式与通道。
- **06**：标题软约束 15 字（页眉超 20 字截断，首页全文不截断）；字数用 CJK 口径；打印使用 `title` 与 `paragraphs` 及其元信息。
- **07**：楷体、2em 缩进、标点紧贴、无图注、打印始终浅色全部沿用；打印字号/行宽/圆角是打印级覆盖（07 已把 A4 版式交给本票）。
- **08**：`PrintDocument` 复用；增量三处——`meta.createdAt`、`print:run` 通道（14→15）、错误码 `E_PRINT_IO`。拼音在渲染层重算，不改 08 的 IPC 载荷形状。
- 已知限制：
  - 非 macOS 若缺 Kaiti SC/STKaiti，会回退到系统字体，断行与页数可能变化；v1 不内置字体。
  - 保留拼音导出 PDF 后，复制/抽取文本会把拼音混进正文（02 已知）；视觉打印不受影响。
  - 灰度打印、真实打印机的不可打印区、双面/多份未做专项验证；A4/100%/无边框留白以 PDF 为准。
  - PDF 嵌入原始插图字节，体积随图片数增长；不做压缩/转码。
  - 不做应用内独立打印预览页；系统打印预览与导出的 PDF 即预览。
  - 单篇打印；汇编成册、批量打印仍在地图「Not yet specified」。

### 8. 用户决策点与影响面较大的默认

**没有必须由用户本人拍板的问题。** 以下四项影响面相对大，均**按用户授权采用推荐方案**，供知悉（不同意可推翻重开本票）：

1. **不做封面页**：首页题头直接接正文，省纸；单篇通常 2–4 页，没有封面也不影响识别。
2. **打印固定 12pt 版式，不跟随阅读器三档字号**：保证任何读者设置下打印稿一致；代价是打印与屏幕大小不 WYSIWYG（屏幕字号仍是 21/24/28px）。
3. **无作者栏**：应用没有作者身份字段，不虚构；日期只放首页元信息，不在页眉重复。
4. **拼音打印默认跟随 `reader.pinyinVisible`**：阅读时关拼音的家长打印也不会默认带拼音；弹层可随时改，不新增持久化键。

### 9. 本次同步的工件

- 打印样张：`.scratch/storiette-mvp/prototypes/09-print/index.html`（屏幕预览 + `@media print` 打印源）、`print-preview.pdf`（Edge 158 headless 真实输出，A4 2 页）、`spec-notes.md`（规格表、验证记录、复现命令、已知限制）。
- `GLOSSARY.md`：打印稿词条补充「固定 A4 版式，不随阅读器字号/夜间模式变化」。
- 本票未新增 ADR：版式决定可逆、无数据/安全架构影响，取舍理由留在本 Answer 与 `spec-notes.md`。
- `map.md`：Decisions so far 追加本票指针；09 关闭后 10 解除阻塞。