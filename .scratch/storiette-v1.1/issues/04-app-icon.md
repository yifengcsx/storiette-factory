# 04 App 图标方向与候选稿

Type: prototype
Status: resolved
Blocked by: 无
Label: wayfinder:prototype

## Question

产出 3 个 App 图标方向稿（1024×1024）并由用户现场挑选，记录选定方向与理由（方向已于 2026-12-04 与用户确认：3 个方向稿、只做 macOS）：

1. 三个方向差异要明显，候选方向建议：① 角色母题（动物/人类小主角）；② 物件母题（纸船/灯笼/画笔等故事物件）；③ 图形字母/店铺符号（「小故事工坊」的字形或工坊意象）。
2. 风格：绘本水彩、温暖、儿童友好；与现有界面水彩封面一致。
3. 可读性：提供方形原图＋macOS 圆角遮罩预览；小尺寸（32/64px）可辨识。
4. 选定后给出：全尺寸 `.icns` 清单（16–1024）、`BrowserWindow` icon 落点、未来打包（electron-builder）图标接线的建议。
5. 资源链接到本票；原型稿放 `.scratch/storiette-v1.1/assets/`。

## Context

- 现状：仓库无 `build/`、`resources/`、`assets/`；唯一 PNG 为测试夹具 `tests/fixtures/scene-800x600.png`；`BrowserWindow` 无 icon：`src/main/index.ts:83-100`；无打包配置（`package.json` 无 build 字段）。
- 品牌串：`package.json:4-5`、`src/main/index.ts:90`、`src/renderer/index.html:6`、`src/renderer/src/views/Library.tsx:78`。
- 工具：ImageGen 本机不可用（模型错误），实际用百炼 `bailian_image_gen`（qwen-image3，1024×1024，prompt_extend=false）；HITL——由用户本人挑选，agent 不代替。

## Answer

- **选定方向：A 角色母题（小狐狸与书）**（2026-12-04 用户确认）。理由：32px 下轮廓最稳、情绪与「儿童故事」一眼可读、与现有水彩封面一致；B 偏品牌图形、C 元素过多且右页有装饰性伪文字。
- **选定资源**：
  - 1024×1024 方形母版：[candidate-a-character.png](../assets/04-icon/candidate-a-character.png)
  - macOS 圆角 256 预览：[candidate-a-character-macos-256.png](../assets/04-icon/candidate-a-character-macos-256.png)
  - 三方向对比图：[candidates-contact-sheet.png](../assets/04-icon/candidates-contact-sheet.png)
- **生产规格**：以 1024 方形母版为唯一源，导出 `.iconset` 的 10 个条目（16/32@1x@2x、128/256/512 各 1x/2x，最终 1024）；`iconutil -c icns` 生成 `icon.icns`。**iconset 内保持方形、不预切圆角**——macOS 自己加圆角遮罩，预切会双重圆角。可对 16/32 做轻微锐化，不改构图/配色。
- **落点建议**：生产资产放 `resources/icon.icns` 与 `resources/icon.png`（1024，供开发预览）；仓库的 `/build/` 被 gitignore，不适合。macOS 的应用图标来自 App Bundle，`BrowserWindow.icon` 在 macOS 不生效；开发时如需 Dock 图标，用 `app.dock.setIcon(...)` 指向 `resources/icon.png`。未来打包（另图）用 electron-builder `mac.icon: resources/icon.icns`（或将 `buildResources` 指向 `resources`）。
- **边界**：本票只定方向与生产规格，不把图标接入应用、不加打包配置（均属 /to-spec 后的实现/发布）。原型稿留在 `.scratch/storiette-v1.1/assets/04-icon/`；实施时以选定母版为准复制到 `resources/`。
- **验收（实施期）**：Dock/Finder 图标正确显示；16/32px 可辨识；移除默认 Electron 图标；不出现双重圆角；`resources/` 被跟踪、应用启动不依赖 `.scratch/`。