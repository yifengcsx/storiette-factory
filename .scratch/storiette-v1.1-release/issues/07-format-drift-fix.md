# 07: 修复既有 format:check 漂移

Type: task
Status: resolved
Blocked by: （无）

## Question

`main`（ae86e4c）上 `npm run format:check` 失败：4 个测试文件存在 Prettier 风格漂移，且与本图任何在途改动无关（文件无 diff）：

- `src/core/prompt/system-prompt.test.ts`
- `src/core/rules/age-bands.test.ts`
- `src/core/validation/validate-story.test.ts`
- `src/renderer/src/views/reader-state.test.ts`

用 `npx prettier --write` 修复（仅格式、不改语义），复跑 `format:check` 与相关单测确认零行为变化。必须在 03 的发布门禁①（format:check 必过）之前关闭。

## 验收

- [ ] `npm run format:check` 全绿。
- [ ] 4 个文件仅含格式改动（diff 可证），相关单测通过。
- [ ] 独立提交（如 `chore(format): 修复 main 既有 Prettier 漂移`）。

## Answer

- Date: 2026-12-06
- 执行：`npx prettier --write` 修复 4 个文件——`src/core/prompt/system-prompt.test.ts`、`src/core/rules/age-bands.test.ts`、`src/core/validation/validate-story.test.ts`、`src/renderer/src/views/reader-state.test.ts`。diff 仅格式：断行合并、行宽重排、文件末尾换行，零语义变化。
- 证据：`npm run format:check` 全绿（All matched files use Prettier code style）；4 个文件单测 127/127 通过。
- 提交：5fd2b71（`chore(format): 修复 main 既有 Prettier 漂移`）。
- 结果事实：03 号票的两个阻塞（02 发布文案、07 本票）均已 resolved ⇒ **03 号票进入前沿**，可执行打包链路入库与 1.1.0 版本提交。