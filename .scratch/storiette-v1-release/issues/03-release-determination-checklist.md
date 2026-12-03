# 03 汇总 v1.0.0 发布判定与检查清单

Type: task
Status: resolved
Blocked by: 01, 02
Label: wayfinder:task

## Question

汇总所有门禁证据，产出 `.scratch/storiette-v1-release/release-checklist.md`：逐项通过/失败、已接受偏差与遗留风险、发布执行的唯一可重复步骤（供另开的执行会话照做）。这是本图的终点。判定「可发布」需所有必过门禁为绿；任何红项使本票保持 open 并记录缺口。

## 检查清单必须包含

- **自动化（在最终候选提交上复跑）**：typecheck、单测、format:check、build、E2E 全量、5 个冒烟。
- **真实端到端冒烟结论（01）** 与 **人工打印对比结论（02）**，含证据路径与日期。
- **密钥零泄露复核**：真实 key canary 在日志、导出包、错误详情零命中。
- **发布执行步骤**：`feat/storiette-mvp` → `main`（`--no-ff`）；版本升 `1.0.0`（`package.json`、`APP_VERSION`、`app-info.test.ts` 与 `zip-library-archive.test.ts` 的版本断言；其余 `0.1.0` 为日志/夹具样例，不改）；重跑自动化；新增 `docs/release-notes-v1.0.0.md` 并链入 README「已知限制」；annotated tag `v1.0.0`；仓库无远端、不 push。
- **已接受偏差/遗留风险**：29 号票拼音开关 `visibility:hidden`、失败/取消不留行、模型自评可能虚高、跨篇风格漂移、拼音词典非 100%、保留拼音的 PDF 复制文本混入拼音、图片不压缩、系统打印可被用户改写、非 macOS 未验证、U3/U5 默认等。
- **失败处理**：任一红项阻塞发布；修复后在新候选提交重跑受影响门禁，并更新本清单。

## Answer

- 结论：**可发布**。产物 [release-checklist.md](../release-checklist.md) 已落盘（判定、证据、风险、唯一执行步骤）。
- 候选：`feat/storiette-mvp` @ `14acf5d`。
- 自动化（2026-12-03 实测）：`typecheck`、809 单测（66 文件）、`format:check`、`build`、E2E 25/25、5 个冒烟全绿。
- 真实世界门禁：票 01（真实端到端冒烟）与票 02（系统打印 vs 导出 PDF）均通过；证据路径、金额与逐页结论见清单 §2。
- 已接受偏差/遗留风险见清单 §3；人工/未自动化项见 §4，其中系统打印 PDF 的 PingFang 小字无文本层为新登记限制。
- 发布执行见清单 §5：合 main `--no-ff` → 升 `1.0.0`（精确落点）→ 复跑自动化 → 写 `docs/release-notes-v1.0.0.md` 并链入 README → annotated tag `v1.0.0`；仓库无远端、不 push。实际执行另开执行会话。

