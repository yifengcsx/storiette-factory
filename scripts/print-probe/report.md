# 打印能力探针报告

- 日期：2026-12-02
- 系统：macOS 27.2.1（Darwin 27.2.0，arm64）
- Electron：45.5.0
- Chromium：156.0.8078.109
- Electron 内置 Node：24.22.3
- 字体：`document.fonts.check('12pt "Kaiti SC"')` = true，`document.fonts.check('8pt "PingFang SC"')` = true；正文 computed `font-size: 16px`（= 12pt）、`line-height: 30.4px`（= 22.8pt）
- 网络：主进程 `webRequest.onBeforeRequest` 拦截并计数 http(s) 请求，实测 0 次；页面只用内联 PNG data URI 与系统字体

## 命令

```bash
npx electron scripts/print-probe/main.mjs   # 生成 tmp/print-probe/probe.pdf + environment.json
node scripts/print-probe/assert-pdf.mjs     # pdfjs-dist 断言，结果写入 tmp/print-probe/results.json
```

产物：`tmp/print-probe/probe.pdf`（3 页）、`environment.json`、`results.json`。`tmp/` 已被 `.gitignore` 忽略，PDF 不入库。

## 结果

| 能力 | 期望 | 实测 | 结论 |
|---|---|---|---|
| `@page` A4 + 18mm/20mm 页边距 | 媒体框 595×842pt ±1；margin box 落在边距带 | 媒体框 594.96×841.92pt；页眉左缘 x=56.69pt（=20mm），页眉基线 813.4pt、页脚基线 22.9pt 均在上下 18mm 带内 | 通过 |
| `@page :first` 隐藏首页页眉 | 第 1 页顶部 18mm 带内无文本 | 顶部边距带为空；首页品牌行基线 781.2pt 位于正文区（内容起点 790.9pt 以下），不是页眉 | 通过 |
| 第 2 页起 `@top-left` / `@top-right` 页眉 | 第 2 页页眉 = 左《屋顶上的灯笼》+ 右小故事工坊 | 第 2、3 页顶部带：左《屋顶上的灯笼》（x=56.7pt）、右小故事工坊（x=499.3pt），左右分列页宽中线两侧 | 通过 |
| `@bottom-center` `counter(page)` / `counter(pages)` | 每页「第 N 页 / 共 M 页」，N=页码，M=实际页数，含首页 | 第 1/2/3 页依次为「第 1 页 / 共 3 页」「第 2 页 / 共 3 页」「第 3 页 / 共 3 页」；M=3=实际页数 | 通过 |
| `break-inside: avoid` 满宽 4:3 插图块 | 120×90mm 整块落在单一页，不跨页、不裁切 | 位图全文档仅绘制 1 次，位于第 2 页：339.75×255.00pt（120×90mm，±2pt），x=128.25pt、y=475.92–730.92pt，四边均未越出 18/20mm 页边距；FIGMARK-TOP 与 FIGMARK-BOTTOM 均在第 2 页 | 通过 |
| 12pt 楷体 / 行高 1.9 / ruby 拼音不压行 | rt 6.6pt（55%），拼音上缘不越过上一行基线，同行拼音不重叠 | 44 个拼音块，字号中位数 6.60pt，跨 2 行；最小行间净空 6.18pt（阈值 3pt）；最小横向间隙 1.18pt（无重叠）；正文 12.00pt；相邻基线最常见间距 22.5pt，带拼音行 24.8pt | 通过 |
| 页码自然分页 | 页数 ≥ 2 | 3 页 | 通过 |

补充事实：页眉/页脚由 CSS margin box 生成，`displayHeaderFooter: false`、`margins` 四边 0、`printToPDF` 参数与 spec §8.2 一致。

### 证据类型

- 页尺寸与页数：`pdfjs-dist` 读取 PDF 媒体框与 `document.numPages`。
- 页眉/页脚：`page.getTextContent()` 的文本块坐标（`transform[5]` 基线），按「页高 − 18mm」与「18mm」切出上下页边距带；页眉带再按页宽中线分左右拼接。
- 插图：遍历 `page.getOperatorList()`，用 `OPS.save/restore/transform` 维护 CTM，在 `paintImageXObject` 处得到位图的实际落点与显示尺寸；再用位图内 `FIGMARK-TOP` / `FIGMARK-BOTTOM` 文本坐标核对上下边界都在同一页。
- 拼音：文本块的基线 y、`height`（上缘）、`width`（右缘）与字号；按汉字基线把 rt 归行，比较「拼音上缘 vs 上一行基线」净空和同行相邻拼音的水平间隙。

### 文本抽取注意（24/31 复用）

PDF 子集字体的 ToUnicode 会把部分汉字映射为康熙部首（U+2F00–U+2FDF，如「小」→ U+2F29），并把「页」映射为 U+2EDA（⻚）。断言先做 `NFKC` 归一化，再显式把 U+2EDA 映射为「页」。这是抽取层现象，不影响版面与视觉；后续 24/31 写 PDF 文本断言时必须做同样归一化，否则会误报。

### 断言灵敏度自检（变异实验，均已还原）

- 插图：把图片临时改为 600mm 高 → 断言失败：位图 1701pt 高、y=−910.08pt、标记分落第 3 与第 5 页，证明「跨页/裁切」能被检出。
- 拼音字号：把 `rt` 临时改为 100% → 「拼音存在」断言失败（中位字号 12pt ≠ 6.6pt）。
- 拼音压行：`rt` 100% 且正文 `line-height: 1` → 「不压行」断言失败（拼音上缘越线 −0.02pt）。附带观察：`rt` 100% 但行高 1.9 时 Chromium 会撑高行盒，仍不碰撞。
- 以上变异后均恢复探针页面并重新跑出 10/10 通过。

## 失败项与建议

无失败项。六项能力在 Electron 45.5.0 / Chromium 156 内全部通过，**无需回开 09 打印规格**，24 号票可开工。

剩余风险（不阻塞本票）：

- spec §8.3 要求的真机「系统打印 → 存储为 PDF」逐页对比仍需在 macOS 真机完成（本探针只覆盖 `printToPDF` 通道）。
- 非 macOS 缺楷体时的回退、其他插图比例、灰度打印未在本探针覆盖。
- 探针正文为原创样例文本，页数由内容自然决定；正式故事的字数与分页会不同，验收只看版式规则而非固定页数。