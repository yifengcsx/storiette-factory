# 12 打印能力探针（Electron 45.5.0 / Chromium 156）

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11
Spec: [spec.md](../spec.md) §8.3、Further Notes 闸门 1/2
Phase: P0 门禁

## 目标

在正式实现打印前，用最小探针验证 Electron 45.5.0（Chromium 156）是否支持 09 打印规格依赖的 CSS 能力。**这是硬门禁：探针失败就停止，回开 09，不得静默降级。**

## 范围

**做**

- 独立探针脚本：`scripts/print-probe/`，可直接 `npx electron scripts/print-probe/main.mjs` 运行，不依赖业务代码。
- 新增 `pdfjs-dist` 为 devDependency（测试侧依赖；24/31 复用）。
- 探针页面至少覆盖：
  - `@page { size: A4; margin: 18mm 20mm; }`；
  - `@page :first` 隐藏页眉、第 2 页起显示 `@top-left` / `@top-right` 页眉；
  - `@bottom-center { content: "第 " counter(page) " 页 / 共 " counter(pages) " 页" }`，含首页；
  - 一段会产生至少 2 页的中文正文；
  - 一个 `break-inside: avoid` 的满行宽 4:3 块，验证不跨页、不裁切；
  - 12pt 楷体、行高 1.9 的 ruby 拼音样例（`rt` 55%），验证不压行、不与上行碰撞。
- 用 `webContents.printToPDF` 输出 PDF，参数与 spec §8.2 一致：`pageSize:'A4'`、`preferCSSPageSize:true`、`printBackground:true`、四边 margin 0、`displayHeaderFooter:false`。
- 用 `pdfjs-dist`（devDependency）读取 PDF：页尺寸、页数、每页文本抽取。
- 生成 `scripts/print-probe/report.md`：环境（macOS 版本、Electron、Chromium）、命令、断言结果、失败项截图/文本摘录；PDF 输出到 `tmp/print-probe/`（gitignored），不提交大文件。
- 在 12 号票结论中明确写出：通过 / 失败；若失败，缺哪项能力、建议回开 09 的哪一节。

**不做**

- 不实现正式打印视图、打印弹层、`print:run` 或 PDF 文件命名（24 号票）。
- 不修改故事库、不调用 AI、不增加运行时依赖。
- 不把探针代码并进 `src/`。

## 本票决定（推荐方案）

1. **探针独立于应用**：避免业务代码尚未成型时被脚手架阻塞；只依赖 11 安装的 Electron 与 devDependencies。
2. **PDF 解析用 `pdfjs-dist`**：测试侧依赖，后续 24/31 复用（DT09）。
3. **报告入库、PDF 不入库**：报告记录可复现命令与结果；PDF 每次生成，避免仓库膨胀。
4. **失败即停**：任何一项失败都不得用「运行时再说」绕过；24 号票不得在失败状态下开工。

## 实施要点

- `main.mjs` 用 `app.whenReady()` 创建隐藏 `BrowserWindow`，`loadFile('probe.html')`，等待 `document.fonts.ready` 与图片 decode 后调用 `printToPDF`。
- 探针页面用内联 data URI 图片或纯 CSS 块，禁止外网请求。
- PDF 断言：
  - 第 1 页宽高 ≈ 595×842 pt（±1）；
  - 页数 ≥ 2；
  - 第 2 页文本含页眉标题与「小故事工坊」，第 1 页不含页眉；
  - 每页底部含「第 N 页 / 共 M 页」，M 等于实际页数；
  - 图片块完整出现在某一页，不被切分（按文本/占位标记核对）；
  - 拼音样例在 PDF 文本中存在，且行距/位置不重叠（用探针输出的字符坐标或人工截图核对，报告写明证据类型）。
- 报告模板：

```markdown
# 打印能力探针报告
Date / OS / Electron / Chromium
Command
## 结果
| 能力 | 期望 | 实测 | 结论 |
...
## 失败项与建议
```

## 验收标准

- [ ] `npx electron scripts/print-probe/main.mjs` 可重复运行并生成 PDF。
- [ ] `report.md` 记录环境、命令、六项能力逐项结论与证据。
- [ ] 页尺寸、页数、页眉首页隐藏/第 2 页显示、页脚 `counter(pages)`、`break-inside`、12pt 拼音六项全部通过。
- [ ] 若任一项失败：票置为阻塞，`## Comments` 写清失败项与复现方式，并明确「回开 09」；不得继续 24 号票。
- [ ] 探针不发起任何网络请求；不写入用户故事库。

## 测试映射

- spec §8.3「实现期必须复验」与 Further Notes 闸门 1/2。
- 本票产出的结论是 24、31 的前置事实；不构成正式打印验收。

## 工件引用

- [09 打印规格](../prototypes/09-print/spec-notes.md)
- [09 打印样张](../prototypes/09-print/index.html)
- [spec.md](../spec.md) §8.2–8.3

## 风险

- Chromium 156 与 09 验证用的 Edge 158 可能存在 CSS 支持差异；这正是本票存在的理由。
- 字体缺失会导致断行不同；报告必须记录字体环境，不能把平台差异当成能力缺失。
- `string-set`/`string()` 已知不支持，探针不得依赖它们；页眉用字面量注入。

## Comments

- Date: 2026-12-03
- Merge: `f912137`
- 验证：`npx electron scripts/print-probe/main.mjs` 真实出 PDF；`scripts/print-probe/report.md` 六项能力全部通过（A4 594.96×841.92pt、首页无页眉、第 2 页页眉、counter(pages)、break-inside 整图不跨页、12pt ruby 不压行）。
- 说明：新增 devDependency `pdfjs-dist`；页眉须字面量注入 @page margin box；PDF 文本抽取需 NFKC/康熙部首归一化（24/31 复用）。Electron 45.5.0 二进制惰性安装，本机曾用镜像/缓存补装，未入库。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
