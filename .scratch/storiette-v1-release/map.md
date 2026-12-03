# 小故事工坊 · v1 发布准备地图

Label: wayfinder:map
Status: resolved

## Destination

产出《v1.0.0 发布判定与检查清单》：在「家人自用、仅 macOS、本地源码 tag、无安装包」的范围内，逐项记录自动化门禁、真实端到端冒烟、人工系统打印对比的通过证据，明确已接受偏差与遗留风险，并给出唯一的发布执行步骤。本图只做判定与清单，不执行实际发布（合 main、升版本、打 tag 另开执行会话）。

## Notes

- **范围（2026-12-03 已拍板）**：
  - 发布对象：家人自用；不公开发布 → 许可证（U1）、签名/公证/商店（U2）不做。
  - 平台：仅 macOS 作为 v1 门禁；Windows/Linux 标注「未验证」，不阻塞。
  - 发布物：`main` 上的本地源码 tag；仓库无远端，不涉及 push。
  - 版本：`1.0.0`（`package.json`、`src/core/archive/manifest.ts` 的 `APP_VERSION`、`src/main/app-info.test.ts` 与 `src/main/archive/zip-library-archive.test.ts` 的版本断言；其余 `0.1.0` 为日志/夹具样例，不改），属发布执行。
  - 合入策略：`--no-ff` merge 保留实施票历史，随后 annotated tag `v1.0.0`。
  - 发布说明：新增 `docs/release-notes-v1.0.0.md`（版本、验证证据摘要、已接受偏差与已知限制），并从 README「已知限制」处链接。
  - 已接受风险：spec §Further Notes 全部已知限制；U3 参考图不做；U5 种子池按 spec 默认不另审定。
  - 真实冒烟：1 篇完整真实生成 + 两个测试连接，授权约 0.4–1 元；临时 profile，用户亲手输入两把 key，agent 驱动；结束后核验真实 key 在日志/导出包/错误详情零命中。
  - 人工打印对比：使用真实冒烟生成的那篇故事；用户执行「系统打印 → 存储为 PDF」与导出 PDF 逐页对比；证据存 `tmp/release-v1/`（gitignored）。
- **候选纪律**：人工/真实门禁必须在发布候选提交上执行；门禁之后若有任何代码改动，受影响门禁重跑。任一必过门禁失败 → 发布阻塞，缺陷修复另开实现会话，修复后在新的候选提交上重跑。
- **自动化基线（2026-12-03，`feat/storiette-mvp`）**：typecheck、809 单测、format:check、build、25 条 E2E、5 个冒烟全绿。
- **参考**：spec `.scratch/storiette-mvp/spec.md`（§8.3、Testing Decisions、Further Notes）；实施票 11–32；终点产物 `.scratch/storiette-v1-release/release-checklist.md`（由 03 号票产出）。
- **类型对应技能**：task 按票执行；HITL 票需用户本人参与（输入 key、执行系统打印）。
- **新登记限制（02）**：系统打印 PDF 的 PingFang 小字无文本层（视觉完整）——写入发布说明。

## Decisions so far

- [01 真实端到端冒烟（真实文本＋真实图像）](issues/01-real-e2e-smoke.md)：通过——真实文本/图像测试连接均成功（636ms / 3547ms）；约 58s 生成《纸船转了个圈》并自动入库（3×2048×1536 图、494 CJK 字）；日志/导出包/投影零密钥泄露，约 0.8 元。
- [02 系统打印与导出 PDF 逐页对比](issues/02-system-print-pdf-comparison.md)：通过——3 页对 3 页，页尺寸差 ≤0.4pt，页眉页脚/断行/插图/边距一致；新登记限制：系统打印 PDF 的 PingFang 小字无文本层（视觉完整）。
- [03 汇总 v1.0.0 发布判定与检查清单](issues/03-release-determination-checklist.md)：可发布——自动化全绿（809 单测 / 25 E2E / 5 冒烟）；01/02 真实验证通过；清单与执行步骤见 `release-checklist.md`。

## Not yet specified

（暂无）

## Out of scope

- 公开发布、许可证、签名、公证、商店分发、自动更新。
- Windows/Linux 验证与非 macOS 字体回退门禁。
- 安装包与 `.app` 分发（家人手动构建运行）。
- 参考图风格一致性（U3）、种子池内容审定（U5）。
- 远端 push/托管/备份。
- 实际发布执行（合 main、升版本、写发布说明、打 tag）——另开执行会话，按清单执行。
- v1 之后的版本方向（汇编成书、系列化等）——另开地图。