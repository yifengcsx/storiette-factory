# 03 汇总 v1.0.0 发布判定与检查清单

Type: task
Status: claimed
Blocked by: 01, 02
Label: wayfinder:task

## Question

汇总所有门禁证据，产出 `.scratch/storiette-v1-release/release-checklist.md`：逐项通过/失败、已接受偏差与遗留风险、发布执行的唯一可重复步骤（供另开的执行会话照做）。这是本图的终点。判定「可发布」需所有必过门禁为绿；任何红项使本票保持 open 并记录缺口。

## 检查清单必须包含

- **自动化（在最终候选提交上复跑）**：typecheck、单测、format:check、build、E2E 全量、5 个冒烟。
- **真实端到端冒烟结论（01）** 与 **人工打印对比结论（02）**，含证据路径与日期。
- **密钥零泄露复核**：真实 key canary 在日志、导出包、错误详情零命中。
- **发布执行步骤**：`feat/storiette-mvp` → `main`（`--no-ff`）；版本升 `1.0.0`（`package.json`、`APP_VERSION`、6 处测试断言）；重跑自动化；新增 `docs/release-notes-v1.0.0.md` 并链入 README「已知限制」；annotated tag `v1.0.0`；仓库无远端、不 push。
- **已接受偏差/遗留风险**：29 号票拼音开关 `visibility:hidden`、失败/取消不留行、模型自评可能虚高、跨篇风格漂移、拼音词典非 100%、保留拼音的 PDF 复制文本混入拼音、图片不压缩、系统打印可被用户改写、非 macOS 未验证、U3/U5 默认等。
- **失败处理**：任一红项阻塞发布；修复后在新候选提交重跑受影响门禁，并更新本清单。