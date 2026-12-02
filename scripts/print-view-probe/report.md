# 打印稿视图探针报告（24 号票）

- 日期：2026-12-02
- 分支：`ticket-24`（基线 `feat/storiette-mvp`，含 12/16/23）
- 系统：macOS 27.2（Darwin 27.2.0，arm64）
- Electron：45.5.0；Chromium：156.0.8078.109；Electron 内置 Node：24.22.3
- 字体：`document.fonts.check('12pt "Kaiti SC"')` = true，`document.fonts.check('8pt "PingFang SC"')` = true
- 网络：主进程拦截并计数 http(s) 请求，两份页面均为 0 次（插图是内联 PNG data URI）

## 探针对象

不是仿制页面：`render.mjs` 通过 Vite SSR 加载应用真实的
`src/renderer/src/print/PrintRoot.tsx`，并内联真实的
`src/renderer/src/print/print.css`（顶层样式表，含 `@page`）。fixture
`PrintDocument` 有 7 段正文、2 张满宽插图，首段含已知音节（雪/停/声）。
`printToPDF` 参数由主进程 runner 的 `buildPdfPrintOptions()` 生成后写入
`print-options.json`，探针与实现共用同一份参数。

页面同时放入两个「不应打印」标记（`#root` 里的应用 UI 占位、`role="dialog"`
里的弹层占位），用来验证 `@media print` 只显示 `#print-root`。

## 命令

```bash
export PATH=/Users/guanyifeng/.nvm/versions/node/v24.22.2/bin:$PATH
node scripts/print-view-probe/render.mjs                       # 真实 PrintRoot + print.css → HTML
npx electron scripts/print-view-probe/main.mjs                 # 真实 Electron printToPDF → PDF
node scripts/print-view-probe/assert-pdf.mjs                   # pdfjs-dist 断言 → results.json
```

产物：`tmp/print-view-probe/{pinyin-on,pinyin-off}.pdf`、`print-options.json`、
`environment.json`、`results.json`。`tmp/` 已被 `.gitignore` 忽略，PDF 不入库。

## 结论（六项）

| # | 验收项 | 实测（拼音开 / 关） | 结论 |
|---|---|---|---|
| 1 | 页尺寸 A4 595×842pt ±1 | 594.96×841.92pt / 594.96×841.92pt | 通过 |
| 2 | 页数 ≥ 2，由内容自然分页 | 4 页 / 3 页（拼音改变断行与页数，spec 允许） | 通过 |
| 3 | 第 2 页起页眉左《标题》右「小故事工坊」；第 1 页无页眉 | 第 2 页左半《屋顶上的灯笼》、右半小故事工坊；第 1 页顶部 18mm 带为空 | 通过 |
| 4 | 每页页脚「第 N 页 / 共 M 页」，M=实际页数，含首页 | 4 页：第 1/2/3/4 页 / 共 4 页；3 页：第 1/2/3 页 / 共 3 页 | 通过 |
| 5 | 插图满宽 120×90mm、完整单页、不跨页/不裁切/不缩放 | 开：第 2 页 339.75×255.00pt @(128.25, 370.92)，第 3 页同尺寸 @(128.25, 346.17)；关：第 2、3 页各一张 | 通过 |
| 6 | 拼音开含已知音节且 rt 6.6pt；关时 PDF 文本零拼音 | 开：468 个拼音块，字号中位数 6.60pt，xuě/tíng/shēng 均命中；关：0 个拼音块 | 通过 |

补充断言（同批 24/24 通过）：

- 首页含完整标题与元信息「…生成于 2026-12-02」；「— 完 —」在末段之后（PDF 文本可抽取）。
- 正文 12pt（中位数 12.00）；关拼音时相邻汉字基线最常见间距 22.5pt（≈12pt×1.9，±0.5）；
  开拼音时最小基线间距 24.7pt（ruby 撑高行盒，不压行）。
- `#root` 应用 UI 与 `role="dialog"` 弹层标记在 PDF 文本中零命中；屏幕上
  `#print-root` computed `display:none`、`#root` 为 `block`。
- 夜间模拟：页面 `body` 带夜间配色（`#262B22`/`#E7E9DC`）与 `class="night"`，
  `print.css` 的 `@media print` 以 `!important` 覆盖为白底深字；PDF 页眉/页脚/正文颜色正常。

## 证据类型

- 页尺寸/页数：`pdfjs-dist` 读取 PDF 媒体框与 `document.numPages`。
- 页眉/页脚：`page.getTextContent()` 文本块坐标（`transform[5]` 基线），按
  「页高 − 18mm」与「18mm」切上下页边距带；页眉带再按页宽中线分左右拼接。
- 插图：遍历 `page.getOperatorList()`，用 `OPS.save/restore/transform` 维护 CTM，
  在 `paintImageXObject` 处得到位图落点与显示尺寸；断言 120×90mm、四边在页边距内、
  每张只绘制一次。
- 拼音：文本块字号（transform 缩放）+ 文本抽取；关闭时用「纯拉丁/声调字符」正则全文档计数。
- 屏幕/打印可见性：Electron 内 `getComputedStyle`（屏幕）与 PDF 文本标记（打印）。

## 文本抽取注意（24/31 复用）

PDF 子集字体的 ToUnicode 会把部分汉字映射为康熙部首（U+2F00–U+2FDF，如「小」→ U+2F29），
并把「页」映射为 U+2EDA（⻚）。断言先做 `NFKC` 归一化，再显式把 U+2EDA 映射为「页」。
另外连续行内拼音会被抽取成「xuě tíng」这样的多音节块，拼音正则需要允许空格分隔。
以上都是抽取层现象，不影响版面与视觉。

## 已知限制与交接

- 本探针只覆盖 `printToPDF` 通道；spec §8.3 要求的 macOS 真机「系统打印 → 存储为 PDF」
  逐页对比仍须在发布前人工完成。系统打印参数映射由 `print-runner.test.ts` 的窗口桩覆盖。
- 探针用 `printToPDF` 直接出 PDF，参数取自 runner 的纯函数；`printToPDF` 的调用与写盘
  在真实窗口上的组合由 26 号票接线后验证。
- 非 macOS 缺楷体时的回退、其他插图比例、灰度打印未覆盖；页数随内容自然变化，验收看版式规则。
- 完整 UI 链路（弹层入口、阅读器/成品预览按钮）在 31 号票。