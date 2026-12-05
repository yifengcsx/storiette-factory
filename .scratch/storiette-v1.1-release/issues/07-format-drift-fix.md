# 07: 修复既有 format:check 漂移

Type: task
Status: open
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