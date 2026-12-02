# 31 E2E 基座与主链路冒烟

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 26、28、29、30、24
Spec: [spec.md](../spec.md) Testing Decisions、E2E 冒烟路径 1–6、9
Phase: P5 验收

## 目标

建立 Playwright-Electron 端到端测试基座：临时 userData、文本/图像本地 stub、对话框桩、确定性夹具；覆盖书架→创作台→成品→阅读器→打印 PDF 的主链路与设置测试连接。自动化绝不调用真实 AI。

## 范围

**做**

- `playwright.config.ts`、`tests/e2e/`；新增 `@playwright/test` devDependency；`test:e2e` 脚本替换 11 的占位。
  - `fixtures.ts`：启动 Electron；设置 `STORIETTE_E2E=1`、`STORIETTE_USER_DATA_DIR=<temp>`、`STORIETTE_IMAGE_BASE_URL=http://127.0.0.1:<port>`；同时把 `HOME` / `XDG_CONFIG_HOME` / `APPDATA` 指向临时目录以隔离 Chromium 缓存；测试结束关闭并清理临时目录。
  - `dialog-stubs.ts`：用 `electronApp.evaluate` 覆写 `dialog.showSaveDialog` / `showOpenDialog` / `showMessageBox`，按用例返回固定路径/取消。
  - `stub-server.ts`：Node `http` 服务，同时模拟 OpenAI 兼容文本接口与 DashScope 图像异步任务；端口随机。
  - `story-fixture.ts`：一份通过 14 号硬校验的故事 JSON（标题/一句梗概/3–12 段/视觉锚/主标签/辅标签/结局/2–4 场景/四维自检），字数落在 300–800；优先复用 07 的 381 字样文，必要时补齐字段。
  - `image-fixture.ts`：一张小尺寸 4:3 PNG（可缩到 800×600），作为 stub 下载字节；不提交 05 的大图和签名 URL。
  - PDF 断言工具：用 `pdfjs-dist` 读取页尺寸与文本。
- 测试前：`npm run build`（17 的脚本会先重建 Electron ABI）；Playwright 启动构建产物，避免 dev server/HMR 干扰。
- 主链路用例（spec E2E 1–6、9）：
  1. 临时 userData 启动 → 书架空状态 →「写新故事」。
  2. 选 6–7 → 随机惊喜 → 观察四阶段与插图槽位 → 成品预览（已自动入库）→ 去阅读。
  3. 阅读器：切拼音、切字号、切夜间、返回书架；重新进入确认偏好恢复。
  4. 书架：卡片五字段、标签筛选（主/辅）、筛选空态与清除、库空态。
  5. 打印：阅读器打印 → 保留拼音 → 导出 PDF（保存框桩到临时路径）→ 断言 PDF；关拼音重跑；取消保存框不写文件。
  6. 换一篇：成品预览 → 换一篇 → 新故事入库、旧篇仍在；stub 捕获文本请求含最近 5 篇避免清单。
  7. 设置：写草稿 Base URL/Key/模型 → 文本测试连接成功；图片测试缺确认被拒，带确认只发起 1 张（stub 计数），不下载。
- 断言要求：
  - 事件顺序：UI 阶段文案按 `generating → validating → illustrating → done` 出现；插图槽位逐张 ready。
  - 数据：完成后书架卡片出现；`library.db` 可用断言行数（可选）。
  - 偏好恢复：字号/夜间/拼音在重新进入后保持。
  - PDF：页尺寸 595×842 pt（±1）、页数基线、标题/页眉/页脚「第 1 页 / 共 N 页」、拼音开含已知音节（如 `xuě`）、关时零命中；取消不写文件。
  - 避免清单：stub 收到的 user message 含最近 5 篇标题/主标签/结局，最多 5 条。
  - 设置：文本测试不写库、不建会话；图片测试请求恰 1 张 768×768，且无图片下载请求。

**不做**

- 不做失败路径、导入导出、安全边界（32）。
- 不做真实 AI 调用、不提交真实密钥/临时签名 URL。
- 不做像素级截图回归（spec Out of Scope）。
- 不做渲染层组件单测层。
- 不做安装包/签名测试。

## 本票决定（推荐方案）

1. **E2E 启动构建产物**：`npm run build` 后用 `_electron.launch({ args: ['.'] })`；避免 dev server 端口/HMR 不稳定。若构建产物启动困难，再退回 dev server 并记录。
2. **一个 stub 服务双协议**：文本 `/chat/completions`、图像提交/轮询/下载同端口；测试用请求日志断言调用形状与次数（DT17）。
3. **对话框桩用 `electronApp.evaluate`**：不修改生产代码；覆盖保存/打开/消息框。
4. **UI 选择器用 `data-testid` 或 aria-label**：27–30 已要求；测试不依赖 CSS 类名。
5. **断言外部可观察行为**：界面文本、卡片字段、PDF、stub 请求日志；不断言私有方法/SQL（DT18）。
6. **临时 userData**：每个测试文件独立目录；`STORIETTE_USER_DATA_DIR` 由 26 在 ready 前读取。
7. **图像 fixture 小图**：不追求 2048×1536；尺寸不参与业务校验；E2E 关注流程与文件存在。

## 实施要点

- Playwright-Electron 需要 Electron 可执行；用项目 `electron` 依赖，不依赖全局。
- 启动后等待首窗口；设置超时（如 30s）；每个用例独立 app 实例与独立 userData，避免状态串扰。
- Stub 文本响应：
  - 根据请求体 `messages` 判断是否换一篇（含避免清单）；
  - 返回 `{ choices: [{ message: { content: JSON.stringify(storyFixture) } }] }`；
  - 记录请求体到内存，供断言。
- Stub 图像：
  - POST 返回 task_id；
  - GET task：第一次 RUNNING、第二次 SUCCEEDED + image URL；
  - 图片端点返回 fixture PNG；
  - 记录调用次数与请求体（size/n/watermark/thinking_mode）。
- 打印 E2E：
  - 进入阅读器 → 打开打印弹层 → 勾选保留拼音 → 点导出 PDF；
  - `dialog.showSaveDialog` 桩返回 `tmp/e2e/out.pdf`；
  - 等待 `print:run` 完成/文件出现；
  - 用 `pdfjs-dist` 读取页尺寸与文本；
  - 关闭拼音重跑一次；取消保存框断言无新文件。
- 设置 E2E：
  - 在设置页填草稿（Base URL 指向 stub、模型名、假 key）；
  - 文本测试成功显示延迟；
  - 图片测试点按钮先出现确认层；取消后 stub 计数为 0；确认后 stub 图像提交计数 1，尺寸 768×768，无下载。
- 清理：关闭 stub server；删除临时 userData；失败时保留截图/trace 便于诊断（CI 可配置）。
- 测试不得依赖真实时间 3 秒轮询；stub 用「第一次 RUNNING、第二次 SUCCEEDED」，总等待约 6 秒，保证至少覆盖一次轮询。
- 若 E2E 等待过长，可让 stub 第一次直接 SUCCEEDED，减少 3 秒；但至少要有一个用例覆盖 RUNNING 轮询（可放 32）。

## 验收标准

- [ ] `npm run test:e2e` 在干净环境可重复运行；自动重建 Electron ABI；无真实外网请求。
- [ ] 启动使用临时 userData；测试结束清理；不污染开发者真实故事库。
- [ ] 路径 1：空书架 → 写第一篇故事入口可见。
- [ ] 路径 2：随机惊喜生成；四阶段文案与插图槽位可见；成品预览显示「已自动入库」；可去阅读。
- [ ] 路径 3：拼音/字号/夜间切换生效；返回再进入偏好恢复。
- [ ] 路径 4：卡片五字段、主/辅标签筛选、筛选空态与清除、库空态全部覆盖。
- [ ] 路径 5：PDF 页尺寸/页数/页眉/页脚/拼音开关/取消保存框全部断言通过。
- [ ] 路径 6：换一篇后新旧两篇都在；stub 捕获避免清单最多 5 条且字段正确。
- [ ] 路径 9：文本测试成功显示延迟；图片测试缺确认被拒、确认后恰 1 张 768×768、无下载。
- [ ] 事件顺序与 UI 文案一致；插图槽位逐张更新；无重复保存/重复调用。
- [ ] 测试只断言外部可观察行为；无私有方法/SQL/CSS 类名断言。
- [ ] 测试失败时输出可诊断信息（截图/trace/请求日志）；不把真实密钥写入日志。

## 测试映射

- spec E2E 冒烟路径 1–6、9；Testing Decisions 的「E2E」与夹具要求。
- 覆盖 A（提示词结构在 13 单测）、B（管线在 23 单测）的 UI 集成。

## 工件引用

- [spec.md](../spec.md) Testing Decisions、E2E 冒烟路径
- [04 交互笔记](../prototypes/04-ui-ia/interaction-notes.md)（24/24 线框流程）
- [07 样张与 381 字样文](../prototypes/07-typography/index.html)
- [05 真机报告](../research/05-bailian-smoke/report.md)（响应事实，不提交图片 URL）

## 风险

- Playwright-Electron 与 Electron 45.5.0 的兼容性需实测；失败时停下报告，不得换测试框架。
- 对话框桩若在 app ready 前不可用，需在首个窗口出现后覆写；打印/导出用例依赖此桩。
- 3 秒轮询会让 E2E 变慢；控制用例数量，stub 尽量早成功。
- 偏好恢复依赖 DB 持久化；每个用例独立 userData 会重置，恢复断言应在同一 app 内「返回再进入」，或重启 app 但保留 userData。
- 打印 PDF 断言依赖 pdfjs-dist 与字体；页数可能因平台字体不同，基线应按测试环境固定并标注。

## Comments

- Date: 2026-12-03
- Merge: `b4dbd64`
- 验证：`npm run test:e2e` 7/7（路径 1–6、9），真实 Electron + 本地双协议 stub + 对话框桩 + 临时 userData；PDF 页尺寸/页眉页脚/拼音开关/取消不写文件。
- 说明：PDF 页数基线由 code-review 从「≥2」收紧为本环境精确 2 页（拼音开/关），并注明平台字体差异（`faf9429`）；`npm ci` 会清 electron dist 的环境处理未入库。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
