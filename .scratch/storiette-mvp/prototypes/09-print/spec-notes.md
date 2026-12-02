# 09 A4 单篇打印稿 — 终稿规格与验证记录

日期：2026-12-02
对应票：`.scratch/storiette-mvp/issues/09-print-document-spec.md`
状态：**已拍板（grilling；按用户授权采用推荐方案）**
样张：`index.html`（屏幕预览 + `@media print` 打印源）、`print-preview.pdf`（Edge 158 headless 真实打印输出）
依赖事实：02（拼音 ruby 与 printToPDF）、04（打印弹层与入口）、06（标题软约束、字数口径）、07（阅读器视觉规范）、08（PrintDocument / IPC）

## 最终规格表

| 参数 | 值 | 说明 |
|---|---|---|
| 纸张 | A4 纵向（210×297mm） | 两种打印通道一致 |
| 页边距 | 上下 18mm / 左右 20mm | 由 `@page` 定义，是版式唯一来源 |
| 封面页 | 无 | 首页即题头 + 正文；不额外耗纸 |
| 作者栏 | 无 | 单用户本地应用无作者身份；不虚构字段 |
| 页眉 | 第 2 页起：左《故事标题》 / 右「小故事工坊」，8pt | 首页由 `@page :first` 隐藏页眉；标题由打印视图注入 `@page` 字符串（Edge 158 实测不支持 `string-set/string()`，见验证）；标题超 20 字截断（06 的 15 字是软提示） |
| 页脚 | 居中「第 N 页 / 共 M 页」，8pt | `counter(page)` / `counter(pages)`；首页也显示页码 |
| 题头 | 品牌行 8pt + 标题 23pt + 元信息 8.4pt | 元信息＝年龄带 · 主题标签 · 字数 · 生成日期；标题楷体、居中 |
| 正文字体 | Kaiti SC（回退 KaiTi / STKaiti / Noto Serif CJK SC） | 与 07 一致 |
| 正文字号 | **固定 12pt**，不跟随阅读器 21/24/28px | 行高 1.9；打印是独立版式，A4 物理尺寸下稳定输出 |
| 行宽 | 120mm（约 26–30 汉字/行；带拼音约 22–26） | 居中；比阅读器 560px 略宽 |
| 段落 | 首行缩进 2em；段距 1em；左对齐；`line-break: strict` | 与 07 的缩进/标点习惯一致；禁用 justify（02 实测雷区） |
| 孤寡行 | `orphans: 2; widows: 2` | 段首/段尾各至少 2 行 |
| 拼音 | 可选；`rt` 55%（6.6pt），PingFang SC，左侧 0.18em 间距 | 关闭＝`rt{display:none}`；打印弹层「保留拼音」默认跟随 `reader.pinyinVisible`，不新增持久化 |
| 拼音颜色 | `#6E685C` | 打印浅色；比屏幕 muted 略深，保证激光打印可读 |
| 插图 | 满行宽 120mm（4:3 → 90mm 高）；无图注、无圆角、无描边、无阴影 | `break-inside: avoid`，放不下整张推移到下一页，不缩放、不裁切 |
| 分页 | 自然分页，无强制分页符 | 标题块 `break-after: avoid`；插图整体不跨页；「— 完 —」`break-before: avoid` 跟随末段 |
| 主题 | 打印始终浅色（白底 / `#2E2A24` 正文） | 忽略夜间模式与屏幕背景色 |
| 页数 | 由内容自然决定 | 381 字样张（2 图）实测 2 页；拼音开关可能改变断行与页数，均合法 |

## 打印流程与通道（供 spec 落实现）

- 入口：阅读器工具栏「打印」与创作台成品预览「打印」，共用同一个打印弹层；弹层只有「保留拼音」开关 +「系统打印」/「导出 PDF」两个动作（04 的既定交互）。
- 打印 DOM：由发起打印的窗口在 `document.body` 挂载 `#print-root`（portal），屏幕隐藏、打印可见；内容来自 `story:build-print-document`（`PrintDocument`）。同一时刻只打印当前故事。
- 打印前等待：`document.fonts.ready` + 所有插图 `decode()` 完成；再进入打印态，避免缺字/缺图。
- 打印 CSS：`@page` 规则在顶层样式表中；`@media print` 隐藏应用 UI 与弹层，只显示 `#print-root`；`#print-root` 内的楷体/拼音/插图样式与屏幕无关。
- 拼音：打印视图用 core 的纯函数注音器重算（与阅读器同一个 `PinyinAnnotator`）；拼音不落库、不过 IPC、不进导出包。`PrintDocument.includePinyin` 只作为开关回显。
- 导出 PDF：`webContents.printToPDF({ pageSize: 'A4', preferCSSPageSize: true, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } })`；主进程弹保存框；默认文件名「小故事工坊-<标题>.pdf」（非法字符替换为 `_`）。
- 系统打印：`webContents.print({ silent: false, printBackground: true, pageSize: 'A4', scaleFactor: 100, margins: { marginType: 'none' } })`；不设置 `header`/`footer`（避免与 CSS 页眉重复）；系统对话框默认 A4 / 100% / 背景图形开。
- IPC 增量（对 08）：新增 `print:run`（invoke，`{ mode: 'system' | 'pdf' }` → `{status:'cancelled'} | {status:'done', filePath?}`；错误 `E_INVALID_INPUT` / `E_PRINT_IO`）；白名单 14 → 15。`PrintDocument.meta` 增加 `createdAt`（供首页日期）；不新增打印窗口、不新增故事字段。
- 一致性策略：两个通道作用于**同一个窗口、同一份打印 DOM、同一套 CSS**；差异只在最后一步的 Chromium 打印管线（printToPDF vs 系统打印）。

## 验证记录（本机实测）

环境：macOS 27.2（arm64），Microsoft Edge 158.0.4370.45 headless（`--print-to-pdf`，Chromium 158）；与本项目 Electron 45.5.0 的 Chromium 156 相差两个大版本，**实现期须在 Electron 156 复验 @page margin boxes 与 counter(pages)**。

1. **样张输出**：`index.html` → `print-preview.pdf`，2 页；页眉（第 2 页）、页脚页码、题头、两张插图与「— 完 —」均出图；拼音与正文同页可读，无压行。
2. **拼音开关**：`?pinyin=off` 输出 2 页；PDF 文本中 `xuě/tíng/sēn…` 零命中（`rt{display:none}` 后拼音从 PDF 完全消失）；开启时拼音是真实 PDF 文本（可选中）。
3. **`@page` 能力**（隔离用例）：
   - `@top-left/@top-right/@bottom-center` 与 `counter(page)/counter(pages)` 生效；`@page :first` 可隐藏首页页眉。
   - `string-set: storytitle content()` + `string(storytitle)` **不生效**（页眉左空）；改为打印视图注入字面量 `content: "《标题》"` 后生效；动态 `appendChild(<style>)` 注入同一条 `@page` 规则也生效。→ 实现不得依赖 `string-set`。
4. **分页控制**（隔离用例）：
   - `break-inside: avoid`：80mm 高块在页底放不下时整体推到下一页，不跨页。
   - `orphans/widows`：同一填充下，`1/1` 允许 1 行跨页；`2/2` 将整段推走（阳性对照成立）。
   - `break-before: avoid`：「— 完 —」在同填充下与末段一起留在第 2 页；去掉该规则时「— 完 —」单独落到下一页（阳性对照成立）。
5. **屏幕预览**：Edge headless 截图核对工具栏、纸张比例、拼音与插图；屏幕为连续视图，真实分页以 PDF / 打印预览为准。
6. **未验证**：真实 Electron 156 内的 margin boxes / counter；系统打印对话框 →「存储为 PDF」与 printToPDF 的逐页对比（需实现期在 macOS 真机做）；Windows 字体回退；灰度打印；真实打印机不可打印区。

## 复现

```bash
cd .scratch/storiette-mvp/prototypes/09-print
"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  --headless=new --disable-gpu --no-pdf-header-footer \
  --print-to-pdf=print-preview.pdf "file://$PWD/index.html"
```

- 拼音关：URL 追加 `?pinyin=off`。
- PDF 文本/页数核对：本机用 PDFKit 脚本（`PDFDocument.page.string`）；分页视觉核对用 PDFKit 渲染 PNG。

## 已知限制与交接

- Chromium 156 复验 margin boxes/counter 是**实现期验收项**；若不支持，页面规格（页眉/页码）需回到本票重开，不得静默降级。
- 楷体是系统字体：非 macOS 若缺 Kaiti SC 会回退（KaiTi/Noto Serif CJK SC），断行可能变化；v1 不内置字体（07 已定）。打印前必须等字体就绪。
- 系统打印对话框允许用户改纸张/缩放/边距；一致性保证只覆盖**默认设置**（A4 / 100% / 背景图形开）。用户在对话框里改动属于显式覆盖。
- 保留拼音导出 PDF 时，复制/抽取文本会把拼音混进正文（02 已知）；打印视觉不受影响。
- 插图按原字节嵌入，PDF 体积随插图数增长；本票不做压缩/转码。
- 无独立应用内打印预览页（04 的弹层直接触发两个通道）；系统打印预览 / 导出的 PDF 即预览。
- 单篇打印；汇编成册与批量打印仍在地图「Not yet specified」。
- 交接票 10：README 的打印章节可引用本文件与 `print-preview.pdf`。