# 02 拼音标注技术方案研究

Type: research
Status: resolved
Blocked by: —

## Question

为「小故事工坊」的阅读器与打印稿确定汉字注音方案：在 Electron（Chromium）内对 300–800 字中文故事做按词拼音标注，阅读时可显隐，打印时可选保留。

需要回答：

1. 候选方案对比：pinyin-pro、pinyin 及其他维护良好的库——分词、多音字消歧、轻声/儿化、性能（800 字即时标注耗时）。
2. 多音字准确率实测：用 20–50 句儿童故事风格语料抽样，比较各库输出与权威读音，给出可量化的准确率与典型错误类型。
3. 边界处理：标点、数字、英文、叠词、生僻字的注音表现。
4. 渲染方案：HTML `<ruby>` 排版在 Chromium 的兼容性；拼音显隐的 CSS 实现；打印（A4/PDF）时 ruby 的保留与隐藏注意点。
5. 建议：默认库、注音粒度（逐字还是按词）、需要人工兜底的场景清单。

## 产出

`.scratch/storiette-mvp/research/02-pinyin-annotation.md`（中文），含候选对比表、实测数据、推荐方案与理由。实测可在 `/tmp` 临时目录进行；不得修改仓库内除本票与产出文件之外的内容。

## Answer

（2026-12-01，研究代理实测 58 句 / 406 字语料 + Chromium 158 渲染与打印实验）

默认引擎 `pinyin-pro@3.29.5`（`type:'all'`，实测字级准确率 94.1%，多音字 96.0%，一/不变调 100%）；逐字 `<ruby>` 注音 + 词组 `<span class="word">` 包裹、`text-align:left`（禁用 justify）、`line-height:1.75`、`rt{font-size:50%}`；拼音开关用 `rt{display:none}`（行高 ≥1.7 时零回流、不跳动）；打印 `printToPDF({pageSize:'A4', preferCSSPageSize:true, printBackground:true})`，`@media print` 一条规则切换拼音保留与否（实测 PDF 中 rt 为真实文本，隐藏后完全不含拼音）。已知硬伤：**「地/得」结构助词 0% 正确、儿化未实现、轻声 78%**——必须建立**词组级** customPinyin 覆盖词典（切勿单字全量覆盖），`X儿` 的 rt 一律渲染为 `r`，生僻字空拼音不渲染 rt；不要直接消费 `html()` 输出（非汉字逐字符包 span）。

完整 findings：`.scratch/storiette-mvp/research/02-pinyin-annotation.md`