# 小故事工坊 · 产品设计地图

Label: wayfinder:map
Status: resolved

## Destination

产出两份成果：① 仓库根目录 `README.md`（产品愿景与设计蓝图，中文）；② 一套足以让 `/to-spec` 无需再采访即可写出完整 spec 的设计决策集（含问题、方案、用户故事素材、实现决策、测试接缝、范围边界）。本努力只规划，不做功能开发。

## Notes

- **产品**：小故事工坊（Storiette Factory）——面向 6–10 岁儿童的桌面故事应用：AI 生成 300–800 字中文故事（附 2–4 张统一绘本水彩风插图、按词注音拼音），滚动阅读、A4 单篇打印、本地书架收藏。
- **已定基调**（第一至三轮盘问，勿再重议）：
  - 形态：Electron 桌面应用；单用户本地优先，无账号/云同步。
  - 技术：electron-vite + React + TypeScript + Tailwind；单包结构（src/main、src/preload、src/renderer、src/core），core 不依赖 electron。
  - 存储：SQLite（better-sqlite3）存故事元数据与正文；插图文件存 userData 目录，库中存路径；支持整库导出/导入。
  - 文本生成：OpenAI 兼容接口，Base URL / API Key / 模型名均由用户在设置页配置，不预设模型（示意可用 deepseek-v4-pro / deepseek-v4-flash；旧名 deepseek-chat / deepseek-reasoner 已于 2026-07-24 下线，不得使用）。
  - 插图生成：阿里百炼 DashScope 图像 API（用户已有 key，真实试跑见票 05）。
  - 生成流程：灵感输入（可留空）+ 随机惊喜；一次一篇；结构化 JSON 产出（标题/正文/主题标签/插图场景/自检）；插图并行；自动入库；可重试、可换一篇。
  - 拼音：本地库按词注音（pinyin-pro 一类），阅读器 ruby 渲染、可显隐；不让 AI 生成拼音。
  - 阅读/打印：滚动阅读器、字号三档；打印用 webContents.printToPDF 出 A4（可选保留拼音），另提供系统打印；汇编成册不进本版。
  - 视图：书架 / 创作台 / 阅读器 / 设置；打印是阅读器内动作。
  - 质量来源：从世界经典儿童故事（安徒生、格林、伊索、一千零一夜、中国民间故事等）提炼创作方法论与主题标签库；不改编原文、不复制受版权保护内容。
  - 测试接缝：单一应用级接缝 `StoryService`（generate/save/list/load/export/buildPrintDocument），AI 文本与图像客户端接口注入 fake；Vitest 覆盖 core，Playwright-Electron 冒烟关键路径。
  - 命名：中文「小故事工坊」，英文 Storiette Factory。
- **Tracker 约定**：本地 Markdown，见 `docs/agents/issue-tracker.md`；类型对应技能——research→research 技能（AFK 代理）、prototype→prototype 技能（HITL）、grilling→grilling + domain-modeling（HITL）、task→按票执行。
- **词汇**：见根目录 `GLOSSARY.md`，术语以它为准。
- **本努力只产出决策与 README.md**，不写功能代码；实现期在 /to-spec 之后另行开始。

## Decisions so far

<!-- 每关闭一张票，追加一行：- [票名](issues/NN-slug.md): 一句话要点 -->

- [03 百炼图像生成 API 调研](issues/03-bailian-image-api.md): 默认 wan2.7-image（0.2 元/张，4:3 2048*1536，异步任务+轮询，单张调用、n 必须显式 1）；风格一致性靠固定模板+风格锚图，seed 不可复现，URL 24h 失效须即取即存。
- [02 拼音标注技术方案研究](issues/02-pinyin-annotation.md): pinyin-pro 3.29.5 逐字 ruby（实测字级准确率 94.1%；地/得 0%、轻声 78% 需词组级覆盖词典）；line-height 1.75 时拼音开关零回流；printToPDF 用 pageSize A4 + preferCSSPageSize。
- [01 经典儿童故事创作方法论调研](issues/01-classics-methodology.md): 三段式+起承转合叠加、六拍情感弧线（回味点≠寓意）；25 个主题标签（主 1 辅 1–3）；15 条创作原则 + 12 条适龄红线 + 自检 6 问，可直接进提示词。
- [04 界面信息架构与交互流程原型](issues/04-ui-ia-prototype.md): 外壳定为 C 书架中枢（书架即首页，浮动「写新故事」，无侧栏/顶栏）；卡片五字段（封面/标题/标签/字数/日期）；创作台 输入→生成中→插图中→成品预览（已自动入库）/失败；插图单张失败先重试、连续 2 次后可跳过；阅读器三段插图穿插＋工具栏拼音/字号/打印；设置维持百炼固定（通用化提议撤回）。
- [05 百炼密钥试跑验证](issues/05-bailian-key-smoke-test.md): wan2.7-image 真机可用（2048×1536 PNG、约 6 秒/张、异步+3s 轮询）；图片 URL 在 `output.choices[0].message.content[0].image`；水彩风格达成度高、跨图一致；估算 0.4 元/2 张；参考图与 seed 复现未测。
- [06 故事创作提示词体系与质量标准](issues/06-story-prompt-rubric.md): 创作宪法分层提示词（红线全量/15 原则压缩/25 标签+消歧）；6–7 与 8–10 两档（350–550 / 500–750 字）；单次生成 + JSON 四维自检 + 本地硬校验 + 至多 1 次自动重写；换一篇带最近 5 篇避免清单；插图用 visual_anchor + 2–4 段落锚点场景（风格模板归 07）。终稿 `design/06-story-prompt-system.md`。
- [07 视觉与排版规范（阅读器）](issues/07-typography-visual-spec.md): 采用 C 大字共读（Kaiti 24px / 行高 2.0 / 560px），借 A 的 2em 首行缩进与标点紧贴；拼音逐字 ruby 55% + 0.18em 左距；满栏插图无图注；加手动暖暗夜间模式（记住上次，不做自动）。样张 `prototypes/07-typography/`。
- [08 数据模型与 IPC](issues/08-data-model-ipc.md): 只持久化成品（失败/取消会话不落库；≥1 张插图才算成品，规划 2–4）；SQLite 三表（stories / story_illustrations / settings）+ `PRAGMA user_version` 迁移；密钥 safeStorage 加密、只写不读、永不导出；单一 AI 编排接缝 `StoryService` + 生成事件流（generating/validating/rewriting/illustrating/done/failed）；导出为版本化 ZIP（manifest + images，按 id 合并且不覆盖）；阅读器偏好落库、最小窗口 880×600。
- [09 打印稿规格（A4 单篇）](issues/09-print-document-spec.md): 固定 A4 版式（楷体 12pt / 行高 1.9 / 行宽 120mm，边距 18/20mm），无封面、无作者；首页题头含日期，第 2 页起页眉题名 + 品牌、页脚页码；拼音可选（rt 55%，默认跟随阅读器）；插图满 120mm 整张不跨页；自然分页 + 孤寡 2 行；单窗口打印 DOM 双通道共用，新增 `print:run` / `E_PRINT_IO` / `PrintDocument.meta.createdAt`。
- [10 撰写 README](issues/10-readme.md): 仓库根目录 `README.md` 交付：产品愿景 + 设计蓝图（定位/闭环/质量标准/界面/打印/技术/范围/文档导航）；自答 14 组编写决策（不嵌截图、只给技术摘要、明确未实现、不写许可证），无阻塞性用户决策；用户通读认可与 `/to-spec` 由用户发起。

## Not yet specified

- **汇编成书**：多篇故事合成一本"故事书"的排版、目录与批量打印（第一期只做单篇）。
- **系列化故事**：同一主角/世界观跨篇延续，书架上的"系列"组织方式。
- **书架规模扩展**：全文搜索、分页加载、批量管理（故事量大之后才有意义）。

## Out of scope

- 账号/登录、云同步、多设备（单用户本地优先）
- TTS 语音朗读
- 社交分享/评论
- 多语言界面（仅简体中文）
- 家长统计面板
- 原生移动 App

## Answer

（2026-12-02，地图收尾）目的地两项成果均已交付：README 已由用户验收；实现规格已发布为 [spec.md](spec.md)。10 张子票全部 `Status: resolved`，本图关闭。

- `Not yet specified` 的三项（汇编成书、系列化故事、书架规模扩展）不属于本图目的地，保留为后续独立努力的方向，不再作为未决项跟踪。
- `Out of scope` 不变；若未来重新规划，另开新图。