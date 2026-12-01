# 02 拼音标注技术方案研究 — Findings

日期：2026-12-01
对应票：`.scratch/storiette-mvp/issues/02-pinyin-annotation.md`
调研方式：文献 + **本机实测**（58 句 / 406 字自建儿童故事语料；Node 22.14 / Chromium 158 渲染与打印实验）。

## 结论速览

在 58 句 / 406 字的儿童故事测试集上（逐字标注、带调、含轻声），**pinyin-pro 3.29.5 字级准确率 94.1%，hotoo/pinyin 4.0.0 默认 80.8%、开分词 87.2%**；差距几乎全部来自「的地得」与轻声。两库在 800 字文本上的耗时均 < 1 ms，性能不是选型因素。**建议 pinyin-pro 做默认引擎 + 词组级人工覆盖表 + 成稿前人工校对**，而不是追求「一次生成全对」。

## 一、候选库对比（2026-12-01 核对 npm / GitHub API）

| 库 | 最新版（发布日） | 周下载 | 仓库活跃度 | 分词 | 多音字 | 一/不 变调 | 轻声 | 儿化 | 包体积 |
|---|---|---|---|---|---|---|---|---|---|
| **pinyin-pro** | 3.29.5（2026-10-10） | 618,033 | 4.8k★，2026-10-10 有推送 | 内置（逆向最大匹配/最大概率/最少分词） | 词典+分词，实测 96% | ✅ 默认开启 | 部分（词典内） | ❌ 不合并 | 320 KB / gzip 143 KB |
| **pinyin (hotoo)** | 4.0.0（2025-05-21） | 45,449 | 7.8k★，2026-11-28 有推送 | 可选 `segment: true`（Intl.Segmenter / nodejieba / segmentit / @node-rs/jieba） | 弱，实测 82% | ❌ | 弱 42% | ❌ | 61.9 MB（unpacked）/ gzip 2.1 MB |
| cnchar | 3.2.6（2024-03-23） | 4,823 | 3.1k★ | 有插件 | 未实测 | 未实测 | 未实测 | 未实测 | — |
| @napi-rs/pinyin | 1.8.0（2026-09-13） | 8,529 | 活跃 | Rust 原生 | 实测差（见下） | ❌ | ❌ | ❌ | 原生 .node |
| pinyin4js / hanzi-to-pinyin | 2023 / 2022 | — | 停更 | — | — | — | — | — | — |

来源：npm registry（`npm view` 元数据）、[npmjs.com/package/pinyin-pro](https://www.npmjs.com/package/pinyin-pro)、[github.com/zh-lx/pinyin-pro](https://github.com/zh-lx/pinyin-pro)、[npmjs.com/package/pinyin](https://www.npmjs.com/package/pinyin)、[github.com/hotoo/pinyin](https://github.com/hotoo/pinyin)、[npmjs.com/package/@napi-rs/pinyin](https://www.npmjs.com/package/@napi-rs/pinyin)。

补充实测：

- pinyin-pro 支持 `segment()`（返回 `{origin, result}` 词块）与 `polyphonic('行') → ['xíng','háng','hàng','héng']`；后者可直接做「换读音」下拉菜单的数据源（[use/polyphonic](https://pinyin-pro.cn/use/polyphonic.html)）。
- hotoo 的 `heteronym: true` 同样返回全部读音，适合做人工选择 UI；但其**默认不启用分词**，不开分词时逐字取首读音，错误率很高。
- `@napi-rs/pinyin`（Rust）实测更差：`银行→yín xíng`、`重新→zhòng xīn`、`一只→yī zhǐ`；且原生模块在 Electron 需按 ABI 重建，不适合渲染进程。
- pinyin-pro 官网只写「识别准确」，**没有任何可核对的准确率数字**（[pinyin-pro.cn](https://pinyin-pro.cn/)），所以第三方实测是唯一依据。

## 二、多音字准确率（本机实测，可复现）

**方法**：自建 58 句儿童故事风格语料，覆盖 行/重/长/乐/发/得/地/着/了/只/数/种/还/好/为/角/藏/空/觉/背，一·不 变调，儿化 3 句，轻声/AABB 叠词 8 句；逐字对照《现代汉语词典》第 7 版标注（标调符号，轻声不标调）。用 `pinyin(text,{type:'all'})` 过滤 `isZh` 后逐字比较；hotoo 用 `type:'array', style:'tone'`。

| 指标（406 字） | pinyin-pro 3.29.5 | pinyin 4.0.0 默认 | pinyin 4.0.0 `segment:true` | pinyin 4.0.0 `segment:'@node-rs/jieba'` |
|---|---|---|---|---|
| 总体字级 | **94.1%** (382/406) | 80.8% (328) | 87.2% (354) | 86.5% (351) |
| 多音字目标字（272） | **96.0%** | 82.0% | 89.7% | 89.3% |
| 「一/不」变调（11） | **100%** (11/11) | 9.1% | 54.5% | 45.5% |
| 「地/得」结构助词（4） | **0%** | 0% | 0% | 0% |
| 轻声字（73） | **78.1%** (57) | 42.5% | 52.1% | 52.1% |
| 整句全对 | 35/58 | 9/58 | 21/58 | 19/58 |

**pinyin-pro 的典型错误（全部实测）**：`背着→bèi`、`长高→cháng gāo`（应 zhǎng）、`种花→zhǒng huā`（应 zhòng）、`还给→hái gěi`（应 huán）、`慢慢地/高兴地→dì`（应 de）、`跑得很快/我得回家→dé`（应 de/děi）、`箱子→xiāng zǐ`、`星星→xīng xīng`、`朋友/时候/眼睛/葡萄/明白/东西`第二字未轻声、`了不起→liǎo bù qǐ`。
**hotoo 的典型错误**：`都→dū`、`了解→le`、`音乐→lè`、`为什么→wéi shí mó`、`重新→zhòng`、`行走→háng`、`看着→zháo`、`一只→yī`、`只有→zhī`、`高高兴兴→xīng xīng`、`破折号→zhē`。

关键结论（实测 + 官方 issue 互证）：pinyin-pro 的维护者在 [issue #246「语音流变及读音智能识别」](https://github.com/zh-lx/pinyin-pro/issues/246) 中把待办逐项打勾/留空——「一/不」✅、「了」句首 ✅，而**「儿化」❌、「轻声智能识别」❌、「的得地」❌**。也就是说 0% 的「的地得」是已知未实现项（另见 [#210](https://github.com/zh-lx/pinyin-pro/issues/210)、[#177](https://github.com/zh-lx/pinyin-pro/issues/177)）。

**局限声明**：语料刻意密集包含多音字与轻声，5.9% 是**上界**；但「地/得」在叙事文本中几乎每句必现，实际成稿错误率不会明显低于 3%–5%。其中 `个`（这个/一个）按《现汉》标为轻声，若两读都算对，pinyin-pro 升至 383/406（94.3%）。

**性能（实测）**：800 字文本，Node：pinyin-pro 字符串 0.23 ms、`type:'all'` 0.94 ms、`html()` 1.16 ms；hotoo 0.09 / 0.57（分词）/ 3.16 ms（segmentit）。Chromium 158 内：0.153 / 0.651 / 0.727 ms。**逐字注音在 800 字规模上是亚毫秒级，可同步在主线程做。**

## 三、边界情况（实测）

- **标点**：pinyin-pro `type:'all'` 对标点返回 `isZh:false, pinyin:''`，中文标点（，。！？：“”）均正确跳过；hotoo 会把标点与相邻字符合并进同一 token（如 `"：“"`），逐字对齐时要自己拆。
- **数字/英文**：pinyin-pro **按单字符切分**——`2026` 变成 `2 0 2 6`、`Hello` 变成 `H e l l o`；字符串模式可用 `nonZh:'consecutive'` 合并连续非汉字，但 `html()` 的 `wrapNonChinese:true` 仍是每字符一个 `<span>`。hotoo 反而把 `2026`、`Hello` 当作整块保留。→ **若用 pinyin-pro，务必自行按「汉字 / 非汉字连续段」切分，不要直接消费 `html()`。**
- **生僻字**：`㸚`、`𠮷`(U+20BB7) 在 pinyin-pro 返回**空拼音**（`isZh:true` 但 `pinyin:''`）；`𠮷` 还会打乱 hotoo 的数组对齐。`〇→líng` 两库都对。→ 渲染层必须容忍空 `rt`。
- **叠词**：pinyin-pro `高高兴兴→gāo gāo xìng xìng` 正确；`漂漂亮亮→piào piào liàng liàng`（第二个「亮」应为轻声，属轻声漏标）；hotoo 把「兴」读成 xīng。
- **分词质量**：pinyin-pro `segment()` 对 `妈妈`、`银行` 正确，但 `工作→工|作`、`春天→春|天`（过度/不足切分）；`Intl.Segmenter('zh')` 对 `高高兴兴` 切成 `高|高兴|兴`。→ **分词结果只适合做注音消歧，不适合直接当"词"来排版。**

## 四、渲染：`<ruby>` 在 Chromium 中的行为（Chromium 158 实测）

**支持面（文档）**：`<ruby>` Baseline「widely available since July 2015」（[MDN ruby](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/ruby)）；HTML 规范允许**一个 rt 对应多个基字**（词组 ruby 合法）。`ruby-position` Chrome 84+、`ruby-align` Chrome 128+、`ruby-overhang` Chrome 151+；`ruby-merge` 与 `ruby-position: alternate/inter-character` **Chrome 未实现**。当前 Electron 45.5.0 内置 Chromium 156（[releases.electronjs.org](https://releases.electronjs.org/releases.json)），上述属性均可用。

**布局实测**（18–20 px 字号，`rt{font-size:50%}`）：

1. Chromium **会自动把行盒撑高以容纳注音**：line-height 设 1.2 或 1.6，实际行距都是约 **1.61 em**，不会出现注音压上一行字；`ruby-position: under` 则额外增高约 6 px。
2. **开关拼音导致的回流可以做到 0**：`rt{display:none}` 时，两行文本块高在 line-height ≥ **1.7** 时与显示态完全相同（1.7/1.8/1.9/2.0 差值均为 0；1.6 差 3 px，1.4 差 10.8 px）。→ **正文 line-height 取 1.7–1.9，切换拼音不跳动。**
3. **逐字 ruby 会撑宽基字**：`床/chuáng` 单字从 20 px 撑到 33.7 px（+68%）；而**词组 ruby 几乎不撑宽**——「妈妈在银行上班」逐字 144.4 px，按词 140.0 px，纯文本 140.0 px（0% 膨胀）。逐字模式下相邻注音还会连成一串（PDF 里 `yín hángshàng bān` 明显粘连）。
4. **`text-align: justify` 是雷区**：逐字 `<ruby>` 每个都是独立 inline box，两端对齐会把多余空间塞进字与字之间，PDF 里实测被拉出巨大字距。
5. 逐字注音互相挤压使词边界消失；**按词 ruby 的观感明显更好**（`<ruby>银行<rt>yínháng</rt></ruby>`）。

**打印（实测 + 文档）**：

- `--print-to-pdf`（Chromium 打印管线）**会应用 `@media print`**：带 `.screen-only` 的元素未出现在 PDF 中。
- `<rt>` 的拼音是**真实 PDF 文本**（可选中/可检索）；`rt{display:none}` 后 PDF 里**完全不含拼音**（字符串消失）。两种模式一条 `@media print` 规则即可切换。
- 分页：40 段注音文本生成 4 页 PDF，第 2 页首行的注音**完整显示、未被页边裁切**。
- 副作用：保留拼音时，**从 PDF 复制/抽取文本会把拼音混进正文**。若要做「复制纯文本」，需另走一条无 `rt` 的 DOM。
- Electron 侧（[printToPDF 文档](https://www.electronjs.org/docs/latest/api/web-contents#contentsprinttopdfoptions)）：`pageSize` **默认 Letter**，必须显式传 `'A4'`；`margins` 默认约 1 cm；`printBackground` 默认 false；`preferCSSPageSize` 为 false 时**内容会被缩放到纸张**，要 1:1 排版需 `preferCSSPageSize: true` + `@page{size:A4}`（此时 `landscape` 被忽略）。
- 字体：PingFang SC / Songti SC / Kaiti SC 均覆盖 `āáǎà…ǖǘǚǜ`（canvas 实测宽度随字体变化，说明未走回退）。

## 五、建议

**1）默认引擎**：`pinyin-pro@3.29.5`，参数 `{ type:'all', toneType:'symbol', toneSandhi:true }`（`thirdTone` 保持关闭——课本不标「你好→ní hǎo」）。理由：准确率最高、一/不 变调 100%、体积小、有 `customPinyin`/`addDict`/`polyphonic` 三个可编程出口。**不要直接用 `html()` 产出正文**：它逐字包 `<span>`、非汉字逐字符包 span，且会把错误读音固化进结构。

**2）注音粒度**：**逐字 `<ruby>` 做默认**（与汉字 1:1，便于逐字开关、点字查音、与 AI 生成的字符流对齐），但**用 `<span class="word">` 包裹词组**并用 `text-align: left`（禁用 justify）；若产品更重视「读起来像词」，再切到**按词 ruby**（数据源用 `segment()`，但需修补 `工|作`、`春|天` 这类切分）。逐字模式务必给 `rt` 设 `font-size: 50%`、正文 `line-height: 1.75`。

**3）必须人工回退/覆盖的场景**（按实测错误率排序）：

- **「地/得」结构助词**（0% 正确）——用**词组级** `customPinyin` 覆盖（`慢慢地`、`高兴地`、`跑得`、`说得`…）。**切勿对单字做全局覆盖**：实测 `customPinyin({'地':'de'})` 会把 `土地/地方/草地/地图` 全部读错，`{'得':'de'}` 会把 `得到了/我得走` 读错。
- **轻声**（78%）：称谓叠词（妈妈/爸爸/爷爷）、名词后缀「子/头/们」、方位词（上/里/下）、`时候/朋友/眼睛/葡萄/明白/东西/衣服`。
- **儿化**：`儿` 永远输出 `ér`（官方 issue #168 未完成）。渲染层应把「X儿」的 `rt` 改写为 `r`（或 `Xr`），而不是显示 `ér`。
- **多音字专名**：人名、地名、成语（`行长`、`重新`、`还有`）。
- **生僻字/空拼音**：给空 `rt` 兜底，不渲染空标注。

**4）工程要点**：`@media print { .pinyin-off rt { display:none } }`；`body{line-height:1.75}`；`printToPDF({pageSize:'A4', preferCSSPageSize:true, printBackground:true})`；导出前用「无 rt 副本」支持纯文本复制。

## 推荐摘要

> 采用 **pinyin-pro 3.29.5** 逐字注音（`type:'all'`），正文 `line-height:1.75`、`rt{font-size:50%}`、`text-align:left`、词组用 `span.word` 包裹；拼音开关用 `rt{display:none}`，打印用同一条 `@media print` 规则；`printToPDF` 显式 `pageSize:'A4'` + `preferCSSPageSize:true`。建立**词组级**覆盖词典（优先「地/得」与轻声词），并在 AI 成稿后保留一道人工校对；`儿` 统一渲染为 `r`。

## 置信度

- **高**：版本/维护状态、性能数据、`<ruby>` 兼容性与布局实测、打印行为、开关回流阈值（均为本机可复现实测或官方文档）。
- **中高**：准确率数字——语料 58 句/406 字为自建，标注依据《现汉》但仍有少量可争议项（`个`、`了不起`的`不`）；趋势（pinyin-pro ≫ hotoo）稳健，绝对值会随语料浮动 ±3%。
- **中**：hotoo 在「纯多音字消歧」任务上的真实上限——只测了 4 种分词后端，未测 `heteronym + 自建选择器` 的组合。

## 未决问题

1. cnchar（+ cnchar-pinyin）未实测，若其词库更新更快需补测；其 npm 最后发布为 2024-03。
2. 未在**真实 Electron 45 / Chromium 156** 内验证（用 Edge 158 代替，差一个大版本）；`ruby-overhang`(151+) 在旧版 Chromium 上不可用，若需兼容旧版要避免依赖它。
3. 按词 ruby 的分词质量需要一份更大的儿童语料评估（`工作/春天` 类切分错误率未量化）。
4. 未测 `pinyin-pro` 的 `addDict` 用户词典在打包体积上的代价。
5. PDF 的**标签化/无障碍**（`generateTaggedPDF` 仍为 experimental）下 `rt` 的朗读顺序未验证。