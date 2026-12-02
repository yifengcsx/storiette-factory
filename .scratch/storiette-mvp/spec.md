# 小故事工坊 v1 实现规格

Status: ready-for-agent
Type: spec
Date: 2026-12-02
Feature: storiette-mvp

> 本规格由 `/to-spec` 基于已验收的 [README](../../README.md)、[设计地图](map.md) 与 01–10 号设计票合成；不重新采访，不改变已拍板决策。术语以 [GLOSSARY](../../GLOSSARY.md) 为准；架构性决定遵循 [ADR-0001](../../docs/adr/0001-persist-only-finished-stories.md) 与 [ADR-0002](../../docs/adr/0002-api-keys-encrypted-write-only.md)。
>
> 提示词全文以 [06 提示词设计终稿](design/06-story-prompt-system.md) 为唯一文本来源；阅读器数值以 [07 规格](prototypes/07-typography/spec-notes.md) 为唯一来源；打印数值以 [09 规格](prototypes/09-print/spec-notes.md) 为唯一来源；拼音事实以 [02 研究](research/02-pinyin-annotation.md) 为唯一来源；图像 API 契约以 [03 研究](research/03-bailian-image-api.md) 与 [05 真机报告](research/05-bailian-smoke/report.md) 为准。

## Problem Statement

对 6–10 岁孩子的家长来说，想要一篇「今晚就能读」的原创中文短故事，今天要自己拼装一整条流水线：找一个通用聊天机器人写故事，人工判断是否适龄，再找另一个工具画插图，再想办法给汉字加拼音，再排版、打印、归档。每一步都不难，但合在一起就没人负责：故事可能说教、可能复述经典、可能插图风格不统一、拼音可能注错、打印可能把插图切成两半，最后文件散落在下载目录里。

小故事工坊要解决的是「从一个小灵感到一篇可读、可打印、可收藏的完整故事」之间缺失的产品闭环：原创与适龄有闸门，插图、拼音、A4 打印和本地书架都是产品的一部分，而不是家长自己拼装的周边能力。

仓库层面，产品愿景与十张设计票已经集齐，但还没有代码、也没有一份把决策收拢成可执行契约的实现规格；没有它，实现容易在接口、状态机、错误语义和测试接缝上各自漂移。

## Solution

做一个单用户、本地优先的 Electron 桌面应用「小故事工坊」。首页是书架；创作台接收年龄带与灵感（或随机惊喜），一次文本调用产出带四维自检的 JSON 故事，应用做本地硬校验，不合格至多自动重写一次，通过后才并行生成 2–4 张水彩插图，成品自动入库；阅读器提供逐字拼音、字号三档、手动暖暗夜间模式；打印是阅读器与成品预览里的动作，系统打印与导出 PDF 共用同一份固定 A4 打印稿；设置页配置 OpenAI 兼容文本接口与百炼图像密钥，密钥经操作系统钥匙串加密、只写不读、永不导出；整库可导出/导入为版本化 ZIP。

技术上是单包结构：`core` 放领域逻辑与契约类型，不依赖 Electron；`main` 负责窗口、SQLite、文件、网络、密钥、打印与自定义图片协议；`preload` 只暴露白名单桥接；`renderer` 是 React 界面。`StoryService` 是唯一的应用级 AI 编排接缝，测试以 fake 文本/图像客户端与 fake 仓库驱动；真实网络与文件实现只在主进程装配。

## User Stories

### 书架与故事库

1. 作为家长，我希望应用打开后直接进入书架，以便孩子和我一眼看到所有已保存的故事，而不用先找菜单。
2. 作为家长，我希望每张故事卡片显示 4:3 封面缩略图、标题、主题标签、字数和生成日期，以便在打开前就能认出这篇故事。
3. 作为家长，我希望封面自动取序号最小的插图（`scene_index` 最小），以便封面与故事内容一致且不额外花费生成成本。
4. 作为家长，我希望按主题标签筛选书架，以便快速找到「勇气」或「友谊」这类特定主题的故事。
5. 作为家长，我希望筛选同时匹配主标签和辅标签，以便无论我记得哪个标签都能找到故事。
6. 作为家长，我希望书架为空时看到明确的空状态和「写第一篇故事」入口，以便第一次打开时知道该做什么。
7. 作为家长，我希望筛选无结果时看到专门的空状态和「清除筛选」动作，以便不会误以为故事丢了。
8. 作为家长，我希望故事按生成时间从新到旧排列，以便最新的一篇总在最前面。

### 创作台与生成

9. 作为家长，我希望书架右下角有一个浮动的「写新故事」按钮，以便从首页直接开始创作。
10. 作为家长，我希望在创作台选择 6–7 岁或 8–10 岁年龄带，并记住上次选择，以便不用每次重新选。
11. 作为家长，我希望输入不超过 100 字的灵感，也可以留空，以便既能引导故事，也能把选择交给应用。
12. 作为家长，我希望「随机惊喜」抽出主标签、角色、场景和物件组成的创作种子，以便没有灵感时也能得到有变化的故事。
13. 作为家长，我希望灵感与适龄红线冲突时按红线降级改写并记录 `adaptation_note`，以便我的输入永远不会产出不适合孩子的内容。
14. 作为家长，我希望生成过程按「正在创作… → 正在自检…（必要时正在修改…）→ 正在画插图…」显示，以便知道现在进行到哪一步。
15. 作为家长，我希望 2–4 张插图并行生成并逐张显示进度，以便等待时间更短且可预期。
16. 作为家长，我希望成品在创作台直接预览并自动入库，以便不需要记得手动保存。
17. 作为家长，我希望单张插图失败时只重试该张，以便一次瞬时错误不会丢掉整篇故事。
18. 作为家长，我希望同一张插图连续失败 2 次后才出现「跳过」，以便不会过早放弃。
19. 作为家长，我希望最后一张可用插图不能跳过，以便成品至少有一张插图。
20. 作为家长，我希望失败态提供「重试 / 修改灵感 / 前往设置」，以便不用从头再来就能恢复。
21. 作为家长，我希望文本已通过后重试只重画插图，以便不重复支付文本调用。
22. 作为家长，我希望「换一篇」生成新故事并保留旧篇，以便比较两篇故事。
23. 作为家长，我希望换一篇时带上最近 5 篇的标题、梗概、主标签和结局形态作为避免清单，以便新故事不会和最近的故事太像。
24. 作为家长，我希望同一灵感换一篇时保留灵感和年龄带，但更换主角、场景或切入角度中的至少两项，以便主题延续而故事不重复。
25. 作为家长，我希望同一时刻只允许一个生成会话，以便不会出现两套进度或双份花费。
26. 作为家长，我希望离开创作台或退出应用时取消当前生成并清理临时文件，以便不会在看不见的地方继续花费。
27. 作为家长，我希望应用启动时清扫临时文件和无主插图目录，以便崩溃后不留下垃圾或坏数据。

### 故事质量与适龄

28. 作为家长，我希望每篇故事都是原创，不复述、不改编经典原文，以便孩子读到新鲜内容。
29. 作为家长，我希望故事不包含白雪公主、孙悟空等经典专名，以便它不是「简化版经典」。
30. 作为家长，我希望 12 条适龄红线优先于我的灵感和随机种子，以便任何输入都不会突破安全边界。
31. 作为家长，我希望文本先通过模型自检和本地硬校验才生成插图，以便不会得到「图很漂亮但内容不合适」的故事。
32. 作为家长，我希望不合格时最多自动重写 1 次，以便质量有保障但花费可控。
33. 作为家长，我希望字数只数汉字且落在 300–800 之间，以便「一篇短故事」的承诺一致。
34. 作为家长，我希望 6–7 岁和 8–10 岁有不同的字数、句长、结构和幽默参数，以便两个年龄段都合适。
35. 作为家长，我希望每篇故事有 1 个主标签和 1–3 个有序辅标签，且都来自 25 个主题标签库，以便筛选和多样性控制可靠。
36. 作为家长，我希望故事使用八种结局形态之一，并以动作、画面或物件收尾而不是讲道理，以便结尾有余味而不说教。
37. 作为家长，我希望每篇故事保存一句话梗概，以便换一篇去重和未来功能有准确元数据。

### 阅读器

38. 作为孩子，我希望阅读器全屏滚动，顶部有返回、标题和工具栏，以便像翻故事书一样阅读。
39. 作为孩子，我希望每个汉字上方有按词分组的拼音，并且可以一键隐藏，以便不认识的字也能读。
40. 作为家长，我希望拼音由本地注音器从正文重算，不落库、不导出，以便数据干净且可随文本重新生成。
41. 作为家长，我希望字号有三档 21/24/28 px，以便根据孩子和光线调整。
42. 作为家长，我希望有手动切换的暖暗夜间模式并记住上次选择，以便睡前阅读舒适。
43. 作为孩子，我希望插图按故事规划好的段落锚点穿插，满宽显示且没有图注，以便图片跟着故事走。
44. 作为家长，我希望字号、夜间模式和拼音显隐被记住并在下次打开时恢复，以便不用每次重设。
45. 作为家长，我希望从阅读器一键返回书架，以便导航简单。

### 打印

46. 作为家长，我希望从阅读器工具栏或创作台成品预览打印故事，以便在想打印时立即打印。
47. 作为家长，我希望打印弹层只有「保留拼音」和「系统打印 / 导出 PDF」，以便选择简单。
48. 作为家长，我希望打印稿是固定 A4 版式，有首页题头、第 2 页起的页眉和页脚页码，以便打印出来像一本小书。
49. 作为家长，我希望「保留拼音」默认跟随阅读器的拼音开关，以便打印结果和屏幕上看到的一致。
50. 作为家长，我希望插图在分页时保持完整、不被裁切或缩放，以便画面不残缺。
51. 作为家长，我希望导出 PDF 有「小故事工坊-<标题>.pdf」这样的默认文件名，以便容易找到文件。
52. 作为家长，我希望打印不修改故事库、不修改设置，以便这是一个安全的动作。
53. 作为家长，我希望打印始终使用浅色版式，以便夜间模式不会浪费墨水。

### 设置、密钥与数据

54. 作为家长，我希望配置任意 OpenAI 兼容接口的 Base URL、API Key 和模型名，以便使用自己的文本服务。
55. 作为家长，我希望文本「测试连接」可以使用草稿值并报告延迟，以便在保存前验证配置。
56. 作为家长，我希望百炼图像密钥只需填写密钥、模型固定为 `wan2.7-image`，以便不需要了解模型细节。
57. 作为家长，我希望图片「测试连接」在生成测试图前明确确认约 0.2 元花费，以便不会被意外扣费。
58. 作为家长，我希望 API 密钥经操作系统钥匙串加密且保存后不再显示，以便导出的故事库不会泄露密钥。
59. 作为家长，我希望操作系统加密不可用时收到明确警告，以便知道密钥只会保存在本次内存中。
60. 作为家长，我希望密钥永远不出现在导出包、日志和错误详情中，以便分享故事库是安全的。
61. 作为家长，我希望整个故事库导出为一个 ZIP（清单 + 插图），以便备份。
62. 作为家长，我希望导入时按故事 id 合并且永不覆盖已有故事，以便安全地合并两个故事库。
63. 作为家长，我希望导入包中某一篇损坏时只跳过该篇并给出警告，以便其他好故事仍能导入。
64. 作为家长，我希望清单损坏或格式版本过高时整包拒绝导入，以便不会把不兼容数据写进库。
65. 作为家长，我希望数据库升级自动向前迁移，以便更新应用不破坏已有故事。
66. 作为家长，我希望故事库只保存成品，以便书架上永远不出现失败或半成品。

### 应用形态与安全

67. 作为用户，我希望应用只有一个窗口且只允许一个实例，以便不会两个进程同时写同一个库。
68. 作为用户，我希望窗口最小 880×600 并保持可用布局，以便在小笔记本屏幕上正常使用。
69. 作为用户，我希望渲染进程运行在沙箱中，只通过 preload 白名单调用主进程，以便网页内容无法读取我的文件或密钥。
70. 作为用户，我希望插图只能通过应用控制的协议 URL 访问，以便不暴露任意文件读取。
71. 作为开发者，我希望所有领域逻辑不依赖 Electron，可以用 fake 依赖直接测试，以便快速验证核心行为。

## Implementation Decisions

> 本规格的补充拷问只针对 01–10 未覆盖、且实现必须回答的问题。按用户授权，此类问题一律采用推荐方案并记录在 §10「新增默认与跨票覆盖」；经逐项审查，**没有必须由用户本人拍板才能继续写规格的实现决策**。需要用户本人处理的事项（不阻塞本规格）列在 Further Notes。

### 1. 技术栈、工程结构与运行默认

- **技术栈**：electron-vite + React + TypeScript + Tailwind CSS；Electron 45.5.0（Chromium 156，与 09 的验证环境一致）；npm + `package-lock.json`；TypeScript `strict`。
- **单包四区**：`main`（窗口、SQLite、文件、网络、密钥、打印、自定义协议）、`preload`（白名单桥接）、`renderer`（React 界面）、`core`（领域逻辑、契约类型、纯函数）。
- **依赖方向**：`core` 不依赖 Electron，也不依赖 Node 文件系统；`renderer` 只引用 `core` 中平台中立的模块（类型、校验器、提示词渲染、注音器、种子采样、打印文档构建、CJK 计数）；`main` 装配具体实现。共享的 `core` 模块不得引入 `electron` 或 `node:fs`。
- **界面技术**：Tailwind 负责布局与常规组件样式；阅读器排版、`ruby`、`@page` 与打印规则用独立 CSS（含设计令牌），因为 Tailwind 无法表达这些规则。
- **不引入**：路由库、全局状态管理库、i18n 框架、组件库；视图切换与状态由 React 自身管理，界面文案硬编码简体中文。
- **窗口**：单实例锁 + 单窗口；默认窗口 1080×720，最小 880×600；保留 Electron 默认应用菜单，不自建菜单；第二实例启动时聚焦已有窗口。
- **运行默认**：应用版本 `0.1.0`；显示名「小故事工坊」；无遥测、无自动更新、无外部链接。
- **时间与标识**：`Clock` 注入；所有持久化时间戳为 ISO 8601 UTC；界面日期按本机时区格式化为 `YYYY-MM-DD`；故事 id 与生成 id 使用 UUID v4。
- **日志**：`Logger` 注入；主进程写控制台与 `<userData>/logs/main.log`（单文件上限 5 MB，超限轮转一份）；日志一律脱敏，不含密钥、`Authorization`、完整请求体或故事全文。
- **错误文案**：对外错误 `message` 为简体中文；`code` 为英文常量；跨 IPC 不传堆栈。
- **打包**：v1 交付「可本地构建、可运行」的桌面应用；安装包、代码签名、公证、商店分发与自动更新不在本规格范围（见 Out of Scope）。

### 2. 领域模型与存储

#### 2.1 故事记录

故事只在生成会话达到「成品」时写入故事库；失败、取消、中途退出都不留记录（ADR-0001）。故事表没有状态列，库里每一行天然是成品；故事没有修订号。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT PK | UUID v4，跨导出/导入稳定 |
| `created_at` | TEXT | ISO 8601 UTC，成品完成时刻；书架排序键 |
| `age_band` | TEXT | `6-7` / `8-10`（用户选择值） |
| `mode` | TEXT | `surprise` / `inspiration` |
| `inspiration` | TEXT NULL | 灵感原文（trim 后 ≤100 字）；仅灵感模式 |
| `seed_json` | TEXT NULL | 随机惊喜种子 `{main_tag, character, scene, object}`；灵感模式为 NULL |
| `title` | TEXT | 标题 |
| `one_liner` | TEXT | 一句话梗概，换一篇去重必需 |
| `paragraphs_json` | TEXT | 段落字符串数组（3–12 段） |
| `visual_anchor` | TEXT | 视觉锚全文，插图一致性与未来重画所需 |
| `main_tag` | TEXT | 主标签（1 个） |
| `sub_tags_json` | TEXT | 辅标签数组（1–3 个，有序） |
| `ending_form` | TEXT | 八种结局形态之一 |
| `word_count` | INTEGER | 按 CJK 汉字计数，书架卡片与校验同口径 |
| `text_model` | TEXT | 生成时文本模型名快照 |
| `image_model` | TEXT | 生成时图像模型名快照（v1 恒为 `wan2.7-image`） |
| `prompt_version` | TEXT | 提示词常量版本，诊断用（初始 `1`） |
| `self_check_json` | TEXT | 四维自检全文；仅诊断，不展示、不进 IPC 详情 |

**派生不落库**：拼音（阅读与打印时由注音器重算）、封面（`scene_index` 最小的插图）、插图数量（JOIN 派生）、年龄带文案、书架卡片投影、避免清单（查询派生）。

**两级版本**：DB schema 版（`PRAGMA user_version`）与导出包格式版（`manifest.format_version`）；故事本身没有版本。

#### 2.2 SQLite schema（v1 初始迁移）

```sql
CREATE TABLE stories (
  id               TEXT PRIMARY KEY,
  created_at       TEXT NOT NULL,
  age_band         TEXT NOT NULL,
  mode             TEXT NOT NULL,
  inspiration      TEXT,
  seed_json        TEXT,
  title            TEXT NOT NULL,
  one_liner        TEXT NOT NULL,
  paragraphs_json  TEXT NOT NULL,
  visual_anchor    TEXT NOT NULL,
  main_tag         TEXT NOT NULL,
  sub_tags_json    TEXT NOT NULL,
  ending_form      TEXT NOT NULL,
  word_count       INTEGER NOT NULL,
  text_model       TEXT NOT NULL,
  image_model      TEXT NOT NULL,
  prompt_version   TEXT NOT NULL,
  self_check_json  TEXT NOT NULL
);

CREATE INDEX idx_stories_created_at ON stories(created_at DESC);

CREATE TABLE story_illustrations (
  story_id        TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  scene_index     INTEGER NOT NULL,
  after_paragraph INTEGER NOT NULL,
  description     TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  PRIMARY KEY (story_id, scene_index),
  UNIQUE (story_id, after_paragraph)
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

- 初始迁移在单事务内执行；成功后写 `PRAGMA user_version = 1`（`user_version` 是迁移完成的最后一步）。
- 段落、辅标签、种子、自检用 JSON 文本列；不拆段表/标签表。
- 标签筛选由 SQLite JSON1 完成：匹配 `main_tag` 或 `sub_tags_json` 数组中的任一值；不建标签关联表。
- 25 标签库与八种结局属于创作规则，会演进；**不做 DB CHECK**，生成期校验留在 `core`。
- `(story_id, after_paragraph)` 的唯一约束把「插图锚点互不相同」落到库层。
- 故事 id 跨导出/导入稳定；插图主键为 `(story_id, scene_index)`。

#### 2.3 文件布局与生命周期

- DB：`<userData>/library.db`；启动时开启 `journal_mode=WAL` 与 `foreign_keys=ON`。
- 成品插图：`<userData>/illustrations/<storyId>/<fileName>`；DB 只存相对文件名。
- 生成中临时文件：`<userData>/tmp/generations/<generationId>/<sceneIndex>.<ext>`。
- 成品写入顺序：先把可用临时图移到最终目录，再在单个事务里插入 `stories` 与 `story_illustrations`；DB 写入失败则删除刚移入的目录。
- 取消/退出：中止在途请求，删除该会话临时目录；失败会话保留已验文本与已就绪临时图供重试，应用退出即失。
- 启动清扫：清空 `tmp/generations/`；删除没有对应故事行的孤儿插图目录；后台尽力而为，失败只记日志，不阻塞启动。
- 单实例锁避免两个进程各持一个生成会话、并发写同一库。

#### 2.4 设置键与默认值

| key | 值 | 默认 | 说明 |
|---|---|---|---|
| `text.baseUrl` | 字符串 | `''` | OpenAI 兼容接口 Base URL |
| `text.model` | 字符串 | `''` | 模型名，用户填写，不预设 |
| `text.apiKey` | `enc:v1:<base64>` | 无 | safeStorage 密文 |
| `image.dashscopeApiKey` | `enc:v1:<base64>` | 无 | 百炼 DashScope Key；模型固定 |
| `reader.fontSize` | `s` / `m` / `l` | `m` | 21/24/28 px |
| `reader.nightMode` | `0` / `1` | `0` | 手动暖暗色 |
| `reader.pinyinVisible` | `0` / `1` | `1` | 拼音显隐 |
| `studio.lastAgeBand` | `6-7` / `8-10` | `6-7` | 记住上次年龄带 |

不落设置：当前模式（每次从创作台选择）、滚动位置、窗口尺寸、测试连接结果。

#### 2.5 迁移与启动失败

- 迁移为有序 `Migration[]`，只进不退；初始 `user_version = 1`。
- 从 v2 起，执行迁移前把 DB 复制为 `library.db.bak-v<old>`。
- DB 打开或迁移失败：显示阻塞错误对话框并退出；**不自动重建、不清空、不换新库**。
- 启动清扫在窗口显示后后台执行；不阻塞首屏。

#### 2.6 库导出包与导入

单一 ZIP，默认文件名 `storiette-library-YYYYMMDD.zip`：

```text
manifest.json
images/<storyId>/<sceneIndex>.<ext>
```

清单形状（`format_version: 1`）：

```json
{
  "format_version": 1,
  "app": "storiette-factory",
  "app_version": "0.1.0",
  "exported_at": "2026-12-02T12:00:00Z",
  "stories": [
    {
      "id": "uuid",
      "created_at": "2026-12-02T11:00:00Z",
      "age_band": "6-7",
      "mode": "surprise",
      "inspiration": null,
      "seed": { "main_tag": "分享", "character": "小松鼠", "scene": "雪地", "object": "围巾" },
      "title": "……",
      "one_liner": "……",
      "paragraphs": ["……"],
      "visual_anchor": "……",
      "main_tag": "分享",
      "sub_tags": ["好奇心"],
      "ending_form": "物件式",
      "word_count": 420,
      "text_model": "deepseek-v4-flash",
      "image_model": "wan2.7-image",
      "prompt_version": "1",
      "self_check": { "scores": {}, "weakest": "……", "resemblance": "无", "adaptation_note": "无" },
      "illustrations": [
        { "scene_index": 0, "after_paragraph": 2, "description": "……", "file": "images/<storyId>/0.png" }
      ]
    }
  ]
}
```

- 导出范围：全部故事与全部插图；**不含设置与任何密钥**；不含生成中的会话（本来就不存在）。
- 导出写入：先写临时文件再原子改名；用户取消保存框返回 `cancelled`，不是错误。
- ZIP 实现：纯 JS、无原生 ABI、可流式（`yazl` + `yauzl` 或等价物）；导入必须校验条目路径。
- 导入校验：`format_version` 缺失/非法 → `E_IMPORT_FORMAT`；`> 1` → `E_IMPORT_VERSION`；manifest 级失败整包不导入。
- 按 id 合并：库中已存在同 id → 跳过，不覆盖、不合并；逐篇事务：校验故事对象 → 复制插图 → 事务插入故事与插图行；任一步失败回滚该篇、删除已复制文件、`failed++` 并把原因加入 `warnings`，继续下一篇。
- 必需字段：`id`、`created_at`、`age_band`、`mode`、`title`、`one_liner`、`paragraphs`、`visual_anchor`、`main_tag`、`sub_tags`、`ending_form`、`word_count`、`text_model`、`image_model`、`prompt_version`、`self_check`、`illustrations`（至少 1 张）；`inspiration` / `seed` 可选。未知字段忽略。
- 导入时**重算** `word_count`（CJK 口径），以重算值落库；标签与结局形态只校验类型与非空，不强制当前 25/8 枚举，允许未来演进；导入后书架按调用结果重新 `list`。
- 导入/导出路径只由 main 的对话框决定；渲染进程不能传任意路径。

### 3. 生成会话与状态机

会话是内存对象，不是数据库行。状态：

```text
generating → validating → (rewriting) → illustrating → done | failed | cancelled
```

| 阶段 | 含义 | 出口 |
|---|---|---|
| `generating` | 一次文本调用，产出正文 + 自检 | 成功 → `validating`；传输/服务错误 → `failed(stage=text)` |
| `validating` | 本地硬校验 | 通过 → `illustrating`；不过 → `rewriting` |
| `rewriting` | `validating` 的子状态，带诊断自动重写 1 次 | 再校验：过 → `illustrating`；不过 → `failed(stage=validation)` |
| `illustrating` | 2–4 张插图并行；逐张 `pending/generating/ready/failed/skipped` | 全部场景已决且 `ready ≥ 1` → `done`；`ready = 0` → `failed(stage=illustration)` |
| `done` | 已入库，发 `done` 事件（含 StorySummary），会话销毁 | 终态 |
| `failed` | 保留会话与诊断供重试；不落库 | 重试或取消 |
| `cancelled` | 已中止并清理临时文件 | 终态 |

- 文案映射：`generating`＝正在创作…；`validating`＝正在自检…；`rewriting`＝正在修改…；`illustrating`＝正在画插图…；`rewriting` 不新增顶层状态。
- 文本闸门通过前**不调用图像 API**。
- 生成开始时快照文本配置（Base URL / 模型 / 密钥）与图像密钥；中途改设置不影响本次会话。
- 同一时刻只允许一个会话；已有会话（含 `failed`）时 `generate` 返回 `E_BUSY`，必须先取消/丢弃。

#### 3.1 命令与失败恢复

| 命令 | 允许时机 | 行为 |
|---|---|---|
| `generate(input)` | 无会话 | 建会话；快照配置；开始文本阶段；返回 `generationId` |
| `retryGeneration(id)` | `failed` | `stage=text` → 同输入重跑文本；`stage=validation` → 同输入 + 上次诊断重跑文本；`stage=illustration` → 保留已验文本与已就绪图，只重跑无图场景 |
| `retryIllustration(id, sceneIndex)` | `illustrating` 且该场景 `failed` | 该张 attempt+1，重新生成；不影响其他场景 |
| `skipIllustration(id, sceneIndex)` | `illustrating` 且该场景连续失败 ≥2 | 置 `skipped`；全部场景已决时按 `ready` 数结算 |
| `cancelGeneration(id)` | 任意非终态（`failed` 也可） | 中止在途请求、删除临时目录、发 `cancelled`；离开创作台前由 UI 确认后调用 |

- `generate` 在建会话前检查入参（年龄带、模式、灵感长度）与配置（文本 Base URL/模型/密钥、图像密钥）；不合法返回 `E_INVALID_INPUT`，缺配置返回 `E_CONFIG_MISSING`，都不创建会话、不发请求。
- 手动重试开启一次新的生成尝试；重试后仍适用「至多 1 次自动重写」，文本调用总次数由用户手动重试次数决定。
- **部分产出**：文本已通过、插图部分可用 → 成品；只有文没有图 → 失败，不保存纯文字版；已验文本保留在会话里，重试只重画，不重复花文本 token。
- **最后一张不可跳过**是 UI 约束：只剩一张没有可用插图时，UI 不展示「跳过」；服务端只按 `attempt ≥ 2` 判断是否允许跳过。
- 失败故事不进避免清单（库里没有该行）。
- 离开创作台、前往设置或退出应用：确认后取消并清理；崩溃/断电由下次启动清扫兜底。
- 删除故事、编辑故事不在 v1；`ON DELETE CASCADE` 只是为将来预留。

#### 3.2 生成事件（main → renderer，单向）

```ts
type GenerationEvent =
  | { type: 'state'; generationId: string;
      phase: 'generating' | 'validating' | 'rewriting' | 'illustrating' }
  | { type: 'illustration'; generationId: string; sceneIndex: number;
      status: 'pending' | 'generating' | 'ready' | 'failed' | 'skipped';
      attempt: number; message?: string }
  | { type: 'done'; generationId: string; story: StorySummary }
  | { type: 'failed'; generationId: string;
      stage: 'text' | 'validation' | 'illustration';
      error: ServiceError; canRetry: true }
  | { type: 'cancelled'; generationId: string }
```

事件只承载进度与结果；成品详情在 `done` 后由渲染进程调用 `story:load` 获取。无 token 级流式文本；两次文本调用之间无增量事件。

### 4. 提示词体系、种子与质量闸门

#### 4.1 提示词来源与分层

- 系统提示词是 `core` 中的静态 TypeScript 常量，带 `prompt_version`（初始 `1`），随代码版本管理，不入库、不进设置。
- **唯一文本来源**是 [06 设计终稿 §2](design/06-story-prompt-system.md)：实现必须逐字采用其中的创作宪法，包括 12 条适龄红线全文、15 条创作检查表、25 个主题标签的定义与三组近义消歧、年龄带参数、六拍结构、八种结局形态、JSON 输出契约与四维自检要求。不得删减、改写或把标签的「典型冲突设定」示例塞进提示词。
- 用户消息按 06 §3 的五种模板渲染：随机惊喜、灵感、换一篇（随机惊喜）、换一篇（同一灵感）、失败重试。失败重试模板在原用户消息后追加诊断。

#### 4.2 输出 JSON 契约

模型单次返回单个 JSON 对象；实现不用服务商 JSON mode，也不发送 `response_format`、`seed`、`temperature`、`max_tokens` 等可选参数。

```ts
interface RawStoryOutput {
  title: string
  one_liner: string
  paragraphs: string[]
  visual_anchor: string
  main_tag: string
  sub_tags: string[]
  ending_form: string
  scenes: Array<{ after_paragraph: number; description: string }>
  self_check: {
    scores: {
      age_fit: number
      aftertaste: number
      childlike_language: number
      structure: number
    }
    weakest: string
    resemblance: string
    adaptation_note: string
  }
}
```

- `title` 建议 ≤15 字；`one_liner` 20–40 字；`paragraphs` 3–12 段；`visual_anchor` ≤120 字；单张 `description` 60–120 字；`weakest` 10–60 字。以上长度与句长类均为**软提示**，不触发重写；长度类软提示按 Unicode 码点计（中文标点也算一个字符）。
- `scenes` 2–4 个；`after_paragraph` 从 1 开始、严格递增、互不相同；首图在全文前 1/3 内，末图在后 1/3 内（提示词要求，非本地硬校验）。
- `ending_form` 只能取：反转式、定格式、留白式、回归式、换位式、物件式、转化式、提问式。
- `main_tag` 从 25 标签中选 1；`sub_tags` 1–3 个、不与主标签重复、按重要性排序。

#### 4.3 本地硬校验（触发至多一次自动重写）

1. **JSON 解析**：剥去 Markdown 代码围栏与前后缀后必须是单个对象；兜底取第一个 `{` 到最后一个 `}`。
2. **必填字段与类型**：`title` / `one_liner` / `visual_anchor` 为非空字符串；`paragraphs` 为 3–12 个非空字符串；`main_tag` 为非空字符串；`sub_tags` 为 1–3 个字符串；`ending_form` 在八种枚举内；`scenes` 为 2–4 个对象，每个 `after_paragraph` 为整数且 `description` 为非空字符串；`self_check` 为对象。
3. **字数**：`paragraphs` 拼接后按 CJK 汉字计数（Unicode `Script=Han`，不含标点、空格、数字、拉丁字母），必须在 300–800。
4. **标签**：`main_tag` 与 `sub_tags` 全部在 25 库；无重复；主标签不出现在辅标签中。
5. **场景**：`after_paragraph` 为 1..`paragraphs.length` 的整数；严格递增；互不相同。
6. **自检**：`scores` 四键齐全、均为 1–5 整数、每维 ≥4；`weakest` / `resemblance` / `adaptation_note` 非空；`resemblance` 必须为「无」。
7. **禁用句式**：匹配「这个故事告诉我们」「这个故事教会我们」「我们应该」时，先移除中文引号内的对话再匹配；「小朋友们要」全文匹配（对话内也失败）。
8. **禁用专名**：`title`、`paragraphs`、`one_liner`、`visual_anchor` 与每个 `scenes[].description` 都不得包含：白雪公主、灰姑娘、小红帽、睡美人、青蛙王子、丑小鸭、卖火柴的小女孩、皇帝的新装、海的女儿、阿拉丁、阿里巴巴、辛巴达、孙悟空、猪八戒、唐僧、哪吒、神笔马良、司马光、孔融、曹冲。
9. **模式一致性**：随机惊喜模式下 `main_tag` 必须等于种子主标签；灵感模式不做该检查。

**软提示（只记录、不重写）**：标题超 15 字；`one_liner` 不在 20–40 字；`visual_anchor` 超 120 字；单张 `description` 不在 60–120 字；字数在硬边界内但偏离年龄带目标；平均句长偏离年龄带；种子中的角色/场景/物件未在正文出现（允许温和再解释）。

#### 4.4 自动重写

- 不合格时带具体诊断重写一次；诊断逐条指出规则与位置（字数、锚点、自检分数、禁用句式、禁用专名、模式一致性等）；JSON 解析失败时追加原始输出前 500 字。
- 第二次仍不合格 → `failed(stage=validation)`，不再发第三次文本调用；`details.issues` 保留最后一次诊断列表。
- 重写沿用原用户消息并追加诊断；不新增系统提示词。

#### 4.5 年龄带参数

| 参数 | 6–7 岁 | 8–10 岁 |
|---|---|---|
| 目标字数 | 350–550 字 | 500–750 字 |
| 平均句长 / 单句上限 | 8–12 字 / 20 字 | 12–18 字 / 28 字 |
| 结构 | 三段式为主 | 三段式 + 可回看反转 |
| 反转方式 | 事实反转（误会、影子、巧合） | 认知反转、善意谎言 |
| 恐惧处理 | 可命名、可解释、可解除 | 可写社交性痛苦，但必须有一次「被看见」 |
| 用字圈层 | 尽量 1600 常用字（约 90%+） | 尽量 2500 常用字（约 95%+） |
| 幽默 | 动作错位、夸张、重复变奏 | 双关、谐音、反讽、明知故问 |

两档共同：总字数硬边界 300–800；情绪温度 ≤8/10；高压段落 ≤全文 1/5；对话 ≥1/3 篇幅；一个主角、一个欲望；配角 ≤4 个，各承担阻碍、帮助或镜像之一。

#### 4.6 主题标签、结局形态与禁用专名

25 个标签与五母题簇（主标签采样按簇等权）：

| 母题簇 | 标签 |
|---|---|
| 顽童（6） | 勇气、好奇心、机智、幽默与顽皮、想象、规则与自由 |
| 爱（7） | 亲情、友谊、善良、感恩、分享、同理心、离别与重逢 |
| 自然（3） | 自然与生命、时间与耐心、成长 |
| 自我（6） | 自我接纳、诚实、责任、坚持、失去、怕与安全感 |
| 社群（3） | 公平、合作、身份与归属 |

- 三组消歧：勇气是面对恐惧仍向前，坚持是反复失败仍再来；友谊是关系与互相成全，合作是共同完成一件任务；失去是不可逆的消失，离别与重逢是距离中的牵挂、仍可再会。
- 八种结局形态：反转式、定格式、留白式、回归式、换位式、物件式、转化式、提问式。
- 禁用专名表见 §4.3 第 8 条；标题、正文、梗概、视觉锚与场景描述全覆盖。

#### 4.7 随机惊喜：种子池与采样

- 种子对象：`{main_tag, character, scene, object}`。
- **主标签**：五簇等权 → 簇内均匀；先剔除最近 5 篇的主标签；若某簇因此无候选则跳过该簇；若全部簇都无候选（护栏），回退为全体 25 标签均匀。
- **角色池（24）**：小松鼠、小兔子、小熊、小狐狸、小刺猬、小乌龟、小象、小猴子、小鸭子、小青蛙、小猫、小狗、小蚂蚁、小蜜蜂、小蜗牛、小鹿、小老虎、小企鹅、小海豚、小鲸鱼、小羊、小马、小男孩、小女孩。
- **场景池（16）**：春日森林、夏日河边、秋日果园、冬日雪地、海边沙滩、山顶草地、夜晚院子、雨中屋檐、小镇集市、老式图书馆、学校操场、家门口小巷、阁楼、厨房、菜园、山谷。
- **物件池（16）**：围巾、风筝、灯笼、雨伞、小石头、纽扣、种子、风铃、纸船、手电筒、饭盒、水壶、画笔、口琴、梯子、篮子。
- 角色、场景、物件各均匀抽 1 个；不额外排除最近使用项（主标签已承担多样性控制）。
- 池内容可按同等规模替换；不得引入经典故事专名或不适龄内容。

#### 4.8 换一篇与避免清单

- 「换一篇」是创作台成品预览的动作；旧篇保留，新篇走完整管线并自动入库。
- 换一篇时 `regenerate = true`；服务查询 `created_at DESC` 的最近 5 篇（含刚完成的当前篇），把 `title`、`one_liner`、`main_tag`、`ending_form` 组成避免清单交给提示词。
- 约束（提示词级）：不得复用清单中任何一篇的标题、主角设定、核心冲突与结局走向；主标签不得与最近一篇相同（灵感明确指定时除外）；结局形态不得与最近一篇相同；同一灵感至少更换主角类型、场景、切入角度中的两项。
- 本地硬校验**不检查**避免清单合规性（无法可靠判定「灵感是否明确指定主标签」）；这是提示词约束，真实模型合规性靠提示词与人工抽查。此点列入已知限制。

### 5. AI 客户端与外部契约

#### 5.1 文本客户端

- Base URL 视为 API 根：去除末尾 `/`；若已以 `/chat/completions` 结尾则不再拼接，否则拼接 `/chat/completions`；仅接受 `http` / `https`。界面占位示例可用 `https://api.deepseek.com/v1`。
- 模型名不预设；界面占位示例可用 `deepseek-v4-flash`。旧名 `deepseek-chat` / `deepseek-reasoner` 已于 2026-07-24 下线，不得作为默认或示例。
- 请求头：`Content-Type: application/json`、`Authorization: Bearer <text.apiKey>`。
- 请求体只含 `model` 与 `messages`（system = 创作宪法，user = 渲染后的模板）；不发送 `response_format`、`seed`、`temperature`、`max_tokens`、`stream` 等可选参数。
- 响应读取 `choices[0].message.content`；缺失则视为文本接口契约错误 `E_TEXT_API`。
- 超时 120 秒；支持 `AbortSignal`（取消会话时中止）；不做自动重试。
- 错误映射：网络/超时 →「网络错误」；401/403 →「鉴权失败」；429 →「请求过多」；5xx →「服务错误」；消息含脱敏后的状态码与提供方错误摘要，不含密钥、`Authorization` 或完整请求体。
- 「测试连接」：入参可带草稿 `{baseUrl?, model?, apiKey?}`，缺省回退已保存值；缺项 → `E_CONFIG_MISSING`。发一次最小文本调用（固定短提示，不建会话、不写库），返回 `{ok, latencyMs, message?}`；网络/服务错误不抛异常，`ok:false` + 脱敏消息。

#### 5.2 图像客户端（阿里百炼 DashScope）

- 模型固定 `wan2.7-image`；Base URL 默认为 `https://dashscope.aliyuncs.com/api/v1`，仅测试构建可通过环境变量 `STORIETTE_IMAGE_BASE_URL` 覆盖；设置页不暴露该字段。
- 提交：`POST /services/aigc/image-generation/generation`，请求头 `Authorization: Bearer <image.dashscopeApiKey>`、`Content-Type: application/json`、`X-DashScope-Async: enable`。
- 请求体：

```json
{
  "model": "wan2.7-image",
  "input": { "messages": [ { "role": "user", "content": [ { "text": "<PROMPT>" } ] } ] },
  "parameters": { "size": "2048*1536", "n": 1, "watermark": false, "thinking_mode": false }
}
```

- 不发送 `seed`；不使用反向提示词（wan2.7 不支持）；v1 **不接参考图**；风格一致性靠固定模板 + `visual_anchor` + 逐图场景描述。
- 固定风格模板（来自 05 真机报告，已验证命中水彩风格）：

```text
儿童绘本水彩插画，水彩纸纹理与湿画法晕染，{visual_anchor}，{scene.description}，中景，柔和自然光，低饱和暖色调，大量留白，画面干净，无文字，无水印
```

- 响应：提交返回 `output.task_id`；轮询 `GET /tasks/{task_id}`；`output.task_status` 为 `PENDING` / `RUNNING` / `SUCCEEDED` / `FAILED` / `CANCELED`。成功时图片 URL 位于 **`output.choices[0].message.content[0].image`**（不是 `output.results[].url`）；图片 URL 仅保留约 24 小时，必须即取即存，不持久化 URL。
- 轮询间隔 3 秒；单张超时 120 秒；取消会话时中止轮询与下载。
- 任务 `FAILED` / `CANCELED`、内容审核拒答、侵权拒答或参数错误 → 该张失败，`message` 含脱敏的 code/message 摘要；不自动重试，交用户手动重试或跳过。
- 429 最多退避重试 2 次（约 1s、2s；被拒请求不计费），仍失败则该张失败；其他错误不自动重试；提交超时等「结果不确定」情况不自动重发，交用户手动重试，避免重复计费。
- 下载失败在同一尝试内重试 1 次；保留已成功任务的 URL（内存），手动重试先尝试重新下载，URL 失效才重新提交任务。
- 保存原始响应字节，不转码、不压缩；扩展名按响应 MIME（`image/png` → `.png`、`image/jpeg` → `.jpg`、`image/webp` → `.webp`，未知或缺省 → `.png`）。当前实测 PNG 2048×1536、约 5.9 MB/张。
- 插图并行：2–4 张全部并行提交（低于服务端 5 并发限制）；单张失败按 §3.1 手动重试/跳过。
- 「测试连接」：入参 `{apiKey?, acknowledgeCost: true}`；缺 `acknowledgeCost` → `E_INVALID_INPUT`。用固定提示词真实生成 **1 张** 768×768 小图，只验证提交与任务成功，不下载、不入库、不落盘；约 0.2 元（或消耗北京地域免费额度），UI 必须先确认花费。

#### 5.3 图片访问协议

- 注册自定义协议 `storiette-image://<storyId>/<fileName>`；在 app ready 前注册为 privileged 的 standard/secure scheme，ready 后接管请求。
- main 只把该 scheme 解析到 `<userData>/illustrations/` 下；校验 storyId 与文件名形状，越界/缺失返回 404。
- 渲染进程的封面、阅读器、打印视图都用该 URL；不接收绝对文件路径，也不开放任意 `file://` 读取。

### 6. 服务接缝、IPC 与安全

#### 6.1 服务边界

`StoryService` 是 `core` 中**唯一的应用级 AI 编排接缝**，也是测试主入口：

| 方法 | 输入 | 输出 | 说明 |
|---|---|---|---|
| `generate` | `GenerateInput` | `{generationId}` | 建会话并异步跑管线；已有会话 → `E_BUSY` |
| `retryGeneration` | `{generationId}` | `void` | 仅 `failed` 可用 |
| `retryIllustration` | `{generationId, sceneIndex}` | `void` | 仅 `illustrating` 且该场景 `failed` |
| `skipIllustration` | `{generationId, sceneIndex}` | `void` | 仅连续失败 ≥2 |
| `cancelGeneration` | `{generationId}` | `void` | 任意非终态 |
| `save` | 成品故事 + 插图 | `void` | **内部方法**，不暴露 IPC |
| `list` | `{tag?}` | `StorySummary[]` | 按 `created_at DESC` |
| `load` | `{storyId}` | `StoryDetail` | 不含诊断/去重字段 |
| `exportLibrary` | 目标路径（main 解析） | 导出结果 | 不含设置与密钥 |
| `importLibrary` | 源路径（main 解析） | 导入结果 | 按 id 合并且不覆盖 |
| `buildPrintDocument` | `{storyId, includePinyin}` | `PrintDocument` | 打印视图数据 |

`StoryService` 暴露 `subscribe(listener): unsubscribe`；main 把事件转发到 `story:generation-event`。

`SettingsService` 是薄存取服务，只做 `get / update / testText / testImage`，不编排故事管线；依赖 `SettingsStore`、`SecretCipher`、`TextClient`、`ImageClient`、`Clock`、`Logger`。

**注入依赖**：`TextClient`、`ImageClient`、`StoryRepository`、`SettingsStore`、`IllustrationStore`、`SecretCipher`、`Clock`、`Logger`、`LibraryArchive`（导出/导入 ZIP 与文件读写适配器）。测试全部使用 fake；真实网络/文件实现只在 main 装配。

`PinyinAnnotator` 是 `core` 的**纯函数模块**，由阅读器与打印视图直接调用；**不注入 StoryService**（09 的细化覆盖 08 的依赖清单写法）。

#### 6.2 IPC 契约（15 个 invoke + 1 个单向事件）

| 通道 | 方向/方式 | 入参 | 出参 | 主要错误 |
|---|---|---|---|---|
| `story:generate` | invoke | `GenerateInput` | `{generationId}` | `E_BUSY`、`E_CONFIG_MISSING`、`E_INVALID_INPUT` |
| `story:retry-generation` | invoke | `{generationId}` | `void` | `E_NOT_FOUND`、`E_INVALID_STATE` |
| `story:retry-illustration` | invoke | `{generationId, sceneIndex}` | `void` | `E_NOT_FOUND`、`E_INVALID_STATE` |
| `story:skip-illustration` | invoke | `{generationId, sceneIndex}` | `void` | `E_NOT_FOUND`、`E_INVALID_STATE` |
| `story:cancel-generation` | invoke | `{generationId}` | `void` | `E_NOT_FOUND` |
| `story:list` | invoke | `{tag?}` | `StorySummary[]` | `E_DB` |
| `story:load` | invoke | `{storyId}` | `StoryDetail` | `E_NOT_FOUND`、`E_DB` |
| `library:export` | invoke | 无（main 弹保存框） | `{status:'cancelled'} \| {status:'done', filePath, storyCount, illustrationCount}` | `E_EXPORT_IO`、`E_DB` |
| `library:import` | invoke | 无（main 弹打开框） | `{status:'cancelled'} \| {status:'done', imported, skipped, failed, warnings: string[]}` | `E_IMPORT_FORMAT`、`E_IMPORT_VERSION`、`E_IMPORT_IO` |
| `story:build-print-document` | invoke | `{storyId, includePinyin}` | `PrintDocument` | `E_NOT_FOUND`、`E_DB` |
| `print:run` | invoke | `{mode:'system' \| 'pdf', suggestedFileName?}`（`suggestedFileName` 仅 pdf 模式） | `{status:'cancelled'} \| {status:'done', filePath?}` | `E_INVALID_INPUT`、`E_PRINT_IO` |
| `settings:get` | invoke | 无 | `SettingsView` | `E_DB` |
| `settings:update` | invoke | `SettingsPatch` | `SettingsView` | `E_INVALID_INPUT`、`E_DB` |
| `settings:test-text` | invoke | `TextTestInput` | `TestResult` | `E_CONFIG_MISSING`、`E_INVALID_INPUT` |
| `settings:test-image` | invoke | `{apiKey?, acknowledgeCost: true}` | `TestResult` | `E_CONFIG_MISSING`、`E_INVALID_INPUT` |
| `story:generation-event` | send（main→renderer） | `GenerationEvent` | — | — |

关键载荷：

```ts
interface GenerateInput {
  ageBand: '6-7' | '8-10'
  mode: 'surprise' | 'inspiration'
  inspiration?: string      // inspiration 模式必填，trim 后 1–100 字；surprise 模式忽略
  regenerate?: boolean      // 默认 false；true 时使用换一篇模板与避免清单
}

interface StorySummary {
  id: string; title: string; mainTag: string; subTags: string[]
  wordCount: number; createdAt: string; coverUrl: string
}

interface StoryDetail extends Omit<StorySummary, 'coverUrl'> {
  ageBand: '6-7' | '8-10'
  mode: 'surprise' | 'inspiration'
  inspiration: string | null
  paragraphs: string[]
  images: Array<{ sceneIndex: number; afterParagraph: number; url: string }>
}

interface PrintDocument {
  title: string
  meta: { ageBand: '6-7' | '8-10'; tags: string[]; wordCount: number; createdAt: string }
  includePinyin: boolean
  blocks: Array<
    | { kind: 'paragraph'; paragraphIndex: number; text: string }
    | { kind: 'illustration'; sceneIndex: number; afterParagraph: number; url: string }
  >
}

interface ServiceError { code: string; message: string; details?: unknown }
interface TestResult { ok: boolean; latencyMs: number; message?: string }
```

- `SettingsView`：`{ text:{ baseUrl, model, key:{configured, hint, warning?} }, image:{ model:'wan2.7-image', key:{configured, hint, warning?} }, reader:{ fontSize, nightMode, pinyinVisible }, studio:{ lastAgeBand }, secretStorage:'available'|'unavailable' }`。
- `SettingsPatch`：密钥用 `string | null`（`null` = 清除，省略 = 保持）；只允许已知键，未知键 → `E_INVALID_INPUT`。
- `preload` 只暴露 `window.storiette`：上述 15 个方法 + `onGenerationEvent(cb)`（返回退订函数）。
- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；不开放 `remote`；不关闭 `webSecurity`；设置 CSP（默认仅 `self`，图片允许 `storiette-image:`，开发模式按 HMR 需要放宽）。
- 导出/导入的文件对话框只在 main 打开；渲染进程不能传任意路径。
- 导出/导入只操作已持久化的故事库，可随时进行，不受生成会话影响。

#### 6.3 错误模型

统一形状 `{ code, message, details? }`；`message` 为中文可展示文案；跨 IPC 不传堆栈；main 本地日志脱敏。

| code | 触发 |
|---|---|
| `E_INVALID_INPUT` | IPC 载荷不合形、灵感为空/超 100 字、图片测试缺 `acknowledgeCost`、设置补丁含未知键 |
| `E_NOT_FOUND` | storyId / generationId 不存在或会话已终止 |
| `E_BUSY` | 已有进行中或失败的生成会话 |
| `E_INVALID_STATE` | 当前会话状态不允许该命令（如非 failed 重试、attempt<2 跳过） |
| `E_CONFIG_MISSING` | 生成或测试缺配置；`details.missing` 列键名（如 `['text.baseUrl','text.apiKey']`） |
| `E_TEXT_API` | 文本接口网络/鉴权/服务错误（含脱敏后的状态码与提供方消息） |
| `E_VALIDATION_FAILED` | 自动重写后仍未过硬校验；`details.issues` 为诊断列表 |
| `E_ILLUSTRATION_FAILED` | 全部插图不可用（`ready = 0`） |
| `E_CANCELLED` | 对已取消会话执行操作 |
| `E_DB` | SQLite 读写/迁移失败 |
| `E_EXPORT_IO` | 导出写文件/打包失败 |
| `E_IMPORT_IO` | 导入解包/读文件/复制插图失败 |
| `E_IMPORT_FORMAT` | ZIP 结构、manifest 或故事对象不合法 |
| `E_IMPORT_VERSION` | `format_version` 高于当前支持 |
| `E_PRINT_IO` | 打印任务失败 / PDF 写盘失败 |
| `E_INTERNAL` | 未预期异常（对外不暴露细节） |

#### 6.4 安全基线

- 主进程校验所有 IPC 入参（类型、长度、枚举、未知键）；SQL 全用预编译语句，不拼接。
- 不向渲染进程发送密钥、密文、内部绝对路径（插图、DB、userData）或堆栈；用户通过系统对话框选择的导出/打印目标路径可回传用于展示。
- 日志不含 `Authorization`、密钥、完整请求体；导出包永不含密钥。
- 自定义图片协议只解析到插图目录；ZIP 解包做 zip-slip 防护（拒绝绝对路径、`..`、反斜杠越界）。
- 单实例锁；启动清扫临时与孤儿文件。
- 唯一的出网目标是用户配置的文本接口与 DashScope；无遥测、无自动更新、无外部链接。

### 7. 渲染层与交互

#### 7.1 外壳与响应式

- 外壳为「书架中枢」：无常驻侧栏或顶栏；书架即首页；右下浮动「＋ 写新故事」；右上「设置」；阅读器与创作台为全屏模式并带返回路径。
- 四个视图：书架、创作台、阅读器、设置；打印是阅读器与成品预览里的动作，不是独立视图。
- 窗口最小 880×600；窗口收缩时：插图槽 ≤720px 内宽时单列；成品预览两栏 ≤760px 时堆叠；阅读器工具栏换行。

#### 7.2 书架

- 顶部主题标签 chips：固定展示 25 个标签，可横向换行；选中一个标签即筛选，无选中即全部；筛选匹配主标签或辅标签。
- 卡片五字段：4:3 封面缩略图、标题、主题标签、字数、生成日期；按 `created_at` 从新到旧排列。
- 两种空状态：故事库为空（引导「写第一篇故事」）；筛选无结果（提供「清除筛选」）。
- 点击卡片进入阅读器；右下浮动按钮进入创作台；右上进入设置。

#### 7.3 创作台

- **输入态**：年龄带两档（默认 6–7，记住上次）；灵感文本域（trim 后 ≤100 字，实时字数提示）；「用这个灵感创作」在灵感非空时可用；「随机惊喜」始终可用；生成中禁止修改输入。
- **生成态**：按 §3 的状态文案显示阶段；插图中按场景显示并行槽位与逐张状态；返回/离开需确认并取消会话。
- **成品预览**：显示「已自动入库」；标题、元信息、正文预览与插图；动作「去阅读 / 打印 / 换一篇」；若有场景被跳过，标注「N 张插图连续失败已跳过」。
- **失败态**：显示阶段（文本 / 校验 / 插图）与中文错误消息；动作「重试 / 修改灵感 / 前往设置」。
  - 「重试」调用 `retryGeneration`。
  - 「修改灵感」回到输入态，预填上次年龄带与模式；若上次是灵感模式，预填灵感原文；若上次是随机惊喜，保留随机惊喜选项并允许改为灵感输入；先取消失败会话。
  - 「前往设置」离开创作台并取消失败会话（按会话边界规则）；修复后需重新发起生成。
- **换一篇**：以相同年龄带与模式发起 `generate({..., regenerate:true})`；灵感模式保留同一灵感，随机惊喜模式重新抽种子；旧篇保留。

#### 7.4 阅读器

- 全屏滚动；顶部吸顶工具栏：返回 / 标题 / 拼音开关 / 字号三档 / 夜间 / 打印；按钮字号约 15px。
- 题头居中：标题楷体，字号 = 正文 ×1.9；元信息「年龄带 · 主题标签 · 字数」，字号 = 正文 ×0.7。
- 正文：楷体（`Kaiti SC → KaiTi → STKaiti → Noto Serif CJK SC`）；字号 21/24/28 px，默认 24；行高 2.0；最大宽度 560px；首行缩进 2em；段距 1.4em；左对齐；`line-break: strict`；禁用 `text-align: justify`。
- 拼音：逐字 `<ruby>` + 词组 `span.word`；`rt` 55%、`ruby-position: over`、只在 rt 左侧加 0.18em 间距；开关 `rt{display:none}`，行高 2.0 下零回流；拼音字体 PingFang SC 系。
- 插图：满栏 100%，圆角 10px，无描边、无阴影、无图注；4:3 原图；上下留白约 1.5×正文行高；按 `afterParagraph` 插入，不按「首/中/尾」硬编码。
- 配色：背景 `#F4F1E8`、正文 `#2E2A24`、次要 `#7A7468`、强调 `#6F7F4F`、分隔 `#DCD6C6`。
- 夜间：手动暖暗色（背景 `#262B22`、正文 `#E7E9DC`、次要 `#A6AC97`、分隔 `#3B4235`、卡片 `#2E3529`）；插图 `filter: brightness(.82) saturate(.9)`；记住上次；不做自动/定时；打印始终浅色。
- 偏好持久化：字号、夜间、拼音显隐即时写库并在下次打开时恢复；滚动位置不持久化。

#### 7.5 设置

- 两节：文本接口（Base URL / API Key / 模型名 + 测试连接）；百炼图像（密钥 + 模型固定 `wan2.7-image` + 测试连接）。
- API Key 字段不回显明文或密文；已配置时占位显示尾号提示（如「已配置（…ab12）」）；输入新值即整体覆盖；提供显式清除（写 `null`）。
- 「保存」按钮显式提交文本与图像配置；阅读器偏好与上次年龄带由各自交互即时保存，不依赖设置页保存。
- 「测试连接」使用当前草稿值或已保存值，不写库、不建会话；图片测试先弹花费确认（约 0.2 元，以控制台计费为准）。
- `secretStorage` 不可用或密钥不可读时，设置页常驻警告：不可用时密钥只存内存、每次启动需重输；不可读时视为未配置并提示重新输入。
- 数据管理：导出故事库 / 导入故事库；展示导入的 `imported / skipped / failed / warnings` 与导出的故事数、插图数、目标路径。
- 取消保存/打开对话框不是错误；失败展示中文错误消息。

#### 7.6 打印弹层

- 入口：阅读器工具栏「打印」与创作台成品预览「打印」。
- 弹层只有「保留拼音」开关 +「系统打印」/「导出 PDF」两个动作；不做应用内独立预览页。
- 「保留拼音」默认跟随 `reader.pinyinVisible`；不新增持久化键。
- 触发任一动作时，当前窗口把 `#print-root` portal 到 `document.body`，屏幕隐藏、打印可见；等待 `document.fonts.ready` 与全部插图 `decode()` 后进入打印；打印结束/取消/失败后移除 `#print-root` 并关闭弹层。
- 「导出 PDF」先由 main 弹保存框；默认文件名「小故事工坊-<标题>.pdf」，非法字符 `\/:*?"<>|` 替换为 `_`；取消 → `cancelled`；写盘失败 → `E_PRINT_IO`。
- 「系统打印」只保证系统对话框默认设置（A4 / 100% / 背景图形开）下的一致性；用户手动改纸张、缩放或边距属于显式覆盖。
- 打印不写故事库、不改设置、不消耗 AI 调用；失败故事不可打印（`buildPrintDocument` 返回 `E_NOT_FOUND`）。

### 8. 打印稿规格

#### 8.1 页面与版式

| 项目 | 规格 |
|---|---|
| 纸张 | A4 纵向 210×297 mm |
| 页边距 | 上下 18 mm / 左右 20 mm（`@page`，绝对单位） |
| 封面与作者 | 不做封面页；不设作者栏 |
| 首页题头 | 品牌「小故事工坊」8pt（字距 .3em）→ 标题 23pt（楷体、居中）→ 元信息 8.4pt（年龄带 · 主题标签 · 字数 · 生成于 `YYYY-MM-DD`） |
| 第 2 页起页眉 | 左《故事标题》、右「小故事工坊」，8pt `#7A7468`；首页用 `@page :first` 隐藏 |
| 页脚 | 居中「第 N 页 / 共 M 页」，8pt，含首页 |
| 正文 | 楷体 12pt / 行高 1.9 / 行宽 120 mm / 首行缩进 2em / 段距 1em / 左对齐 / `line-break: strict`；禁用 justify |
| 拼音 | 可选；`rt` 55%（6.6pt）、PingFang SC、`#6E685C`、左侧 0.18em；关闭即 `display:none` |
| 插图 | 满行宽 120 mm（4:3 → 90 mm 高）；方角、无描边、无阴影、无图注；`break-inside: avoid`，放不下整张推移，不裁切、不缩放 |
| 分页 | 自然分页，无强制分页符；孤寡行各 2；标题块 `break-after: avoid`；「— 完 —」8.4pt 居中、字距 .3em、`break-before: avoid`，跟随末段 |
| 主题 | 打印始终浅色（白底 / `#2E2A24` 正文），忽略夜间模式与屏幕背景色 |
| 页数 | 由内容自然决定；拼音开关可能改变断行与页数，两种结果都合法 |

#### 8.2 打印 DOM 与通道

- 打印数据来自 `story:build-print-document`；`PrintDocument.meta` 含 `createdAt`（ISO 8601），打印视图格式化成本地日期。
- 打印视图用 `core` 的纯函数注音器重算拼音；`PrintDocument.includePinyin` 只是开关回显；拼音不落库、不过 IPC、不进导出包。
- 页眉标题由打印视图**注入字面量**到 `@page` margin box（CSS 字符串转义 `\`、`"`、换行）；不得依赖 `string-set` / `string()`（Chromium 158 实测不支持）。标题超过 20 个字符（按 Unicode 码点）时截断为前 19 字符 +「…」；首页标题全文不截断。
- `#print-root` 在顶层样式表中定义 `@page` 规则；`@media print` 隐藏应用 UI 与弹层，只显示打印根。
- 导出 PDF：`printToPDF({ pageSize:'A4', preferCSSPageSize:true, printBackground:true, margins:{top:0,bottom:0,left:0,right:0} })`；`displayHeaderFooter` 保持默认 false，页眉/页脚由 CSS margin box 生成，不使用 Chromium 模板。
- 系统打印：`print({ silent:false, printBackground:true, pageSize:'A4', scaleFactor:100, margins:{marginType:'none'} })`；不设置 `header`/`footer`；份数/双面/页码范围交给系统对话框。
- 两个通道作用于**同一个窗口、同一份打印 DOM、同一套 CSS**；差异只在 Chromium 打印管线的最后一步。
- 取消（系统对话框或保存框）返回 `cancelled`，不是错误；`E_PRINT_IO` 只用于真实打印/写盘失败。
- 打印前所有插图必须 `decode()` 成功；任一失败则中止并返回 `E_PRINT_IO`，不静默缺图。

#### 8.3 打印验收与已知限制

- **实现期必须复验**：在 Electron 45.5.0（Chromium 156）内用 `printToPDF` 输出探针，确认 `@page` margin boxes 与 `counter(page)/counter(pages)` 生效。失败即回开 09 打印规格，不得静默降级为无页眉/无页码。
- **真机手动验收**（macOS，每个发布候选一次）：系统打印 →「存储为 PDF」，与导出 PDF 对比页数、页尺寸、页眉/页脚文字、每页首行与末行、插图所在页与完整性、四边留白；允许图片重编码/字体子集化差异，不允许页数、断行、插图切分、页眉页脚缺失或明显边距差异。
- 已知限制：非 macOS 缺楷体时回退，断行与页数可能变化；保留拼音的 PDF 复制文本会混入拼音；系统打印对话框可被用户改写；插图按原字节嵌入，PDF 体积随图片数增长；不做页码范围/份数/双面 UI；不做应用内预览页。

### 9. 拼音标注

- 引擎 `pinyin-pro@3.29.5`，参数 `{ type:'all', toneType:'symbol', toneSandhi:true }`；`thirdTone` 保持关闭（课本不标「你好→ní hǎo」）。
- 注音粒度：逐字 `<ruby>`，用 `<span class="word">` 包裹词组；不使用 `html()` 输出；不在渲染层直接消费 pinyin-pro 的逐字符 span。
- 覆盖词典：必须建立**词组级** `customPinyin` 覆盖（切勿单字全量覆盖），至少覆盖：
  - 「地/得」结构助词：慢慢地、高兴地、跑得、说得、我得回家、得到了（按词义区分 de / děi / dé）；
  - 轻声：妈妈、爸爸、爷爷、朋友、时候、眼睛、葡萄、明白、东西、衣服，以及名词后缀「子/头/们」与方位词；
  - 人名、地名、成语等专名多音字；
  - 儿化：`X儿` 的 `rt` 一律渲染为 `r`（不显示 `ér`）。
- 生僻字或空拼音：不渲染 `rt`；标点跳过；数字/英文等非汉字连续段不注音，按原样显示。
- 标点：句末标点粘在前一个词块内，避免「。」孤行；配合 `line-break: strict`。
- 纯函数接口（阅读器与打印视图共用）：

```ts
interface PinyinChar { char: string; pinyin: string | null }
interface PinyinWord { text: string; chars: PinyinChar[] }
interface PinyinAnnotator { annotate(paragraph: string): PinyinWord[] }
```

- 性能：800 字标注亚毫秒级，可同步执行；拼音不持久化、不过 IPC、不进导出包。

### 10. 新增默认与跨票覆盖

#### 10.1 本规格新增的默认决定（按用户授权采用推荐方案）

| # | 默认决定 | 理由 |
|---|---|---|
| S1 | npm + `package-lock.json`；TypeScript `strict`；不引入路由/全局状态/i18n 库 | 单包单用户桌面应用，最小依赖 |
| S2 | Electron 45.5.0；升级需重跑打印验收 | 与 09 的验证环境一致 |
| S3 | 默认窗口 1080×720，最小 880×600；保留默认应用菜单 | 04/08 只定了最小尺寸，补默认值 |
| S4 | `GenerateInput` 增加 `regenerate?: boolean` | 06 的换一篇模板与避免清单需要入口；08 契约缺少该标志 |
| S5 | Base URL 视为 API 根，归一化后拼接 `/chat/completions` | OpenAI 兼容接口的通用约定；避免用户填 `/v1` 与否产生歧义 |
| S6 | 文本调用超时 120 秒；不做自动重试 | 失败态已提供手动重试；避免不可见花费 |
| S7 | 图像轮询 3 秒、单张超时 120 秒；429 有限退避；提交结果不确定时不自动重发 | 03/05 的时延与计费事实；避免重复计费 |
| S8 | 图片请求不发送 seed；v1 不接参考图 | seed 不可复现；参考图路径 05 未真机验证 |
| S9 | 图片保存原始字节，扩展名按 MIME，缺省 `.png` | 08 决定不转码；05 实测 PNG |
| S10 | 种子池词表 24/16/16 由本规格给出 | 06 只定了规模，未给词表；可等量替换 |
| S11 | 随机惊喜主标签：剔除最近 5 篇后按非空簇等权 | 落实 06「五簇等权 + 最近 5 篇可行时排除」 |
| S12 | `PinyinAnnotator` 不注入 StoryService | 09 明确为渲染层共享纯函数，覆盖 08 的依赖清单写法 |
| S13 | 阅读器偏好与上次年龄带即时写库；设置页 API 配置用「保存」显式提交 | 阅读偏好需要立即恢复；密钥修改需要显式确认 |
| S14 | 打印前任一插图解码失败即中止并报 `E_PRINT_IO` | 不静默缺图；打印是完整成品动作 |
| S15 | DB 打开/迁移失败显示对话框并退出，不自动重建 | 保护用户故事库，避免误清空 |
| S16 | 导入重算 `word_count`；标签/结局只校验类型，不强制当前枚举 | 08 不做 DB CHECK；允许内容库演进 |
| S17 | 日志写控制台与 `<userData>/logs/main.log`，单文件 5 MB 上限 | 便于诊断；不含遥测 |
| S18 | v1 不做安装包、签名、公证、自动更新 | 未在任何票中决策；列 Out of Scope，用户可另开 |
| S19 | 初始应用版本 `0.1.0`；`prompt_version = "1"` | 导出清单与诊断需要初始版本 |
| S20 | 渲染进程设置 CSP；不关闭 `webSecurity` | Electron 安全基线；开发模式按 HMR 需要放宽 |
| S21 | E2E 用本地 stub 服务与 Electron 对话框桩，不调用真实 AI | 确定性；真实调用只作为用户授权的手动验收 |
| S22 | 卡片/打印日期用本机时区 `YYYY-MM-DD`；持久化时间为 ISO UTC | 显示与存储分离，避免时区歧义 |
| S23 | `core` 不直接使用 `node:fs`；导出/导入通过注入的 `LibraryArchive` 适配器 | 保持 `core` 平台中立、可被渲染进程复用；测试可用 fake 或真实临时目录 |

#### 10.2 跨票覆盖关系

| 事项 | 早期写法 | 最终依据 | 本规格处理 |
|---|---|---|---|
| `PinyinAnnotator` 注入 | 08 列入 StoryService 依赖 | 09 明确为渲染层共享纯函数 | 不注入 StoryService；阅读器/打印视图直接调用 |
| 图片压缩 | 05 报告建议转 JPEG/WebP | 08 与 README：v1 保存原始字节 | 原样保存，不转码 |
| 图片自动重试 | 03 建议单张 2 次重试 | 04/08：手动重试，连续 2 次后可跳过 | 不做自动重试；429 退避除外 |
| 参考图 | 03/README 提及风格锚图 | 05 未真机验证参考图路径 | v1 只用固定模板 + 视觉锚；参考图列为可选增强 |
| 换一篇入口 | 08 的 `GenerateInput` 无标志 | 06 的换一篇模板与避免清单 | 增加 `regenerate?: boolean` |
| 文本可选参数 | 03 参数模板含 `seed` | 06：不发送可选参数；seed 不可复现 | 请求体只含 `model` 与 `messages` |
| `print:run` 与 `E_PRINT_IO` | 08 未含打印通道 | 09 增量 | 白名单 14→15；新增 `print:run` 与 `E_PRINT_IO` |
| `PrintDocument.meta` | 08 无 `createdAt` | 09 增量 | 增加 `meta.createdAt` |
| 绝对路径 | 08 安全基线写「不向渲染进程发送绝对路径」 | 08/09 的导出/打印结果又含 `filePath` | 内部路径（插图/DB/userData）不暴露；用户通过对话框选择的目标路径可回传展示 |
| 打印 `@page` 能力 | 09 基于 Edge 158 实测 | Electron 156 未验证 | 实现期必须复验；失败即回开 09，不静默降级 |
| 迁移写 `user_version` | 08 DDL 草稿在顶部写 `PRAGMA user_version = 1` | SQLite 迁移应在成功后写版本 | 本规格把 `user_version` 作为初始迁移事务成功后的最后一步 |

## Testing Decisions

### 什么算好测试

- 只断言外部可观察行为：`StoryService` 的返回值/事件/错误码、最终落库行与文件、`SettingsService` 的视图与操作结果、纯函数的输入输出、E2E 的界面与 PDF 输出。
- 不断言私有方法调用、SQL 文本、CSS 类名或实现细节。例外是决策本身要求的外部协作约束，例如「文本闸门未过时图像客户端零调用」「导出包不含密钥」——这类断言直接验证产品承诺。
- 测试必须确定性：fake `Clock`、固定 fixture、无真实网络；UUID 视为不透明字符串，不强行断言具体值。
- 每条硬校验规则至少一个失败 fixture 与一个通过对照；每条重试/跳过规则至少一个允许与一个不允许用例；否定式断言配阳性对照（如向每个字段注入禁用专名，确认确实触发重写）。
- 复用设计期的真实工件作为夹具：07 的 381 字样文与 2 张插图、05 的示例图、09 的打印探针结论。不要把真实密钥、真实图片 URL 或 05 的临时签名 URL 提交进仓库。

### 测试接缝

- **单一应用级接缝**：`StoryService`。core 测试以 fake `TextClient`、`ImageClient`、`StoryRepository`、`SettingsStore`、`IllustrationStore`、`SecretCipher`、`LibraryArchive`、`Clock`、`Logger` 驱动；不新增应用级接缝。
- **薄服务**：`SettingsService` 直接测试；不绕过它去测设置存储的内部细节。
- **纯函数**：CJK 计数器、提示词渲染器、硬校验器、种子采样器、拼音注音器、打印文档构建器、清单校验器；直接输入输出测试。
- **真实 SQLite**：仓储与迁移用临时文件或 `:memory:` 测试，覆盖 schema 约束、JSON1 标签筛选、排序、级联与迁移器。
- **真实适配器（本地 stub）**：`TextClient` / `ImageClient` 的 HTTP 契约用本地 stub 服务器测试（不发真实请求），验证 URL 拼接、请求头/体形状、响应解析（特别是 `output.choices[0].message.content[0].image`）、错误映射、超时与取消。
- **E2E**：Playwright-Electron 在应用边界测试；启动临时 userData；文本用本地 stub 服务（通过设置页写入 Base URL），图像用 `STORIETTE_IMAGE_BASE_URL` 指向本地 stub；保存/打开对话框用 `electronApp.evaluate` 桩。除已登记的 `STORIETTE_IMAGE_BASE_URL` 测试覆盖外，不在生产代码里加业务分支。
- **不新增渲染层单测层**：UI 行为由 E2E 与纯函数覆盖；若未来需要组件测试，再单独讨论接缝，不在本规格预设。

### 覆盖矩阵

**A. 提示词与质量闸门**

- 系统提示词逐项包含：12 条红线、25 个标签及定义、三组消歧、八种结局、四维自检、JSON 字段；不包含标签的「典型冲突设定」示例。
- 五种用户消息模板均可渲染：随机惊喜、灵感、换一篇（随机惊喜）、换一篇（同一灵感）、失败重试；避免清单最多 5 条；灵感 ≤100 字。
- 请求体不发送 `response_format` / `seed` / `temperature` / `max_tokens`。
- 每条硬校验规则至少一个失败 fixture，触发一次重写且诊断包含对应规则；第二次仍失败 → `failed`，且只发生两次文本调用。
- 字数边界：含标点、数字、拉丁字母的正文按汉字计数；300 与 800 通过，299 与 801 失败。
- 场景锚点：非递增、越界、重复段、数量 1 或 5 均失败。
- 标签：不在 25 库、主辅重复、辅标签 4 个均失败。
- 自检：任一维 ≤3、`resemblance` 非「无」、`weakest` 为空均失败。
- 禁用句式：叙事文本命中失败；引号内对话命中不失败；「小朋友们要」在对话内也失败。
- 禁用专名：向 `title` / `paragraphs` / `one_liner` / `visual_anchor` / `scenes[].description` 分别注入「白雪公主」，均触发重写。
- JSON 解析：带代码围栏、带前后缀、带空白的输出均可解析；纯文本失败并附原始输出摘录。
- 随机惊喜：`main_tag` 与种子不一致失败；灵感模式不做该检查。

**B. 管线与会话**

- 合法 fixture：一次文本调用成功，零重写；事件顺序 `generating → validating → illustrating → done`；保存恰好一次。
- 文本 HTTP 失败：无图像调用；`failed(stage=text)`；无故事行；手动重试重跑文本。
- 校验失败：一次自动重写；第二次失败 → `failed(stage=validation)`；图像客户端零调用。
- 文本通过、全部插图失败：`failed(stage=illustration)`；无故事行；重试只重跑插图，文本调用次数不增加。
- 部分插图可用：2 张 ready + 1 张 skipped → `done`；只保存 ready 插图；封面取最小 `scene_index`。
- 跳过规则：attempt<2 调用 `skipIllustration` → `E_INVALID_STATE`；attempt≥2 允许；最后一张的跳过限制由 E2E 验证（UI 不展示）。
- 取消：中止请求、删除临时目录、发 `cancelled`、释放 busy、无故事行。
- 忙：会话进行中或失败态再次 `generate` → `E_BUSY`；取消后允许。
- 配置快照：会话中修改设置不影响本次请求。
- 换一篇：`regenerate=true` 时避免清单包含最近 5 篇（含当前篇）且字段正确；同一灵感保留年龄带与灵感；`regenerate=false` 时无避免清单。
- 只存成品：失败、取消、退出都不进 `list`，也不进避免清单。

**C. 种子与去重**

- 种子采样：五簇等权；簇内均匀；最近 5 篇主标签被剔除；空簇跳过；全部被剔除的回退护栏。
- 角色/场景/物件各抽 1 个，来自对应池；池规模 24/16/16。
- 灵感模式不生成种子；故事记录 `seed_json` 为 NULL。

**D. 持久化与迁移**

- 初始迁移设置 `user_version = 1`；三表、索引、外键、唯一约束存在。
- 插入/读取/列表往返；标签筛选匹配主标签与辅标签；按 `created_at DESC` 排序。
- `(story_id, scene_index)` 主键与 `(story_id, after_paragraph)` 唯一约束拒绝重复；删除故事时插图行级联。
- 迁移器按顺序执行、只进不退；v2 前生成备份（用测试迁移验证）。
- 启动清扫删除 tmp 与孤儿插图目录；有故事行的目录保留。

**E. 导出/导入**

- 导出：ZIP 含 `manifest.json` 与全部插图；清单字段正确；不含设置与密钥；默认文件名格式正确；取消不是错误。
- 导入：按 id 合并且不覆盖；逐篇事务；坏一篇只失败该篇并继续；manifest 级损坏整包不导入；更高版本拒绝；未知字段忽略；缺少必需字段/图片 → 该篇失败；重算 `word_count`。
- 安全：zip-slip 路径（绝对路径、`..`、反斜杠）被拒绝；导入不触碰设置与密钥。
- 导入后 `list` 返回新故事；重复导入同一包全部跳过。

**F. 设置与密钥**

- `settings:get` 只返回 `configured/hint/warning`，绝无明文或密文；尾号提示正确。
- `settings:update`：新值覆盖、`null` 清除、省略保持；未知键 → `E_INVALID_INPUT`。
- safeStorage 不可用：密钥只存内存、`secretStorage:'unavailable'`、警告；不可读：视为未配置并返回 `warning:'unreadable'`。
- 文本测试连接：草稿值优先、缺项 → `E_CONFIG_MISSING`、不发故事调用、不写库；结果不入库。
- 图片测试：缺 `acknowledgeCost` → `E_INVALID_INPUT`；带确认时只提交 1 张 768×768、不下载、不落盘；失败返回 `ok:false`。
- 导出包、日志、错误详情均不含密钥或 `Authorization`。

**G. 拼音**

- 词组级覆盖用例：慢慢地/高兴地/跑得很快/我得回家/得到了；妈妈/朋友/眼睛/葡萄/明白/东西/衣服；儿化 `X儿` 的 rt 为 `r`；生僻字空拼音不渲染 rt；标点跳过；数字/英文不注音。
- 标点粘连：句末标点在前一个词块内；不出现「。」孤行。
- 拼音不落库：保存前后 DB 无拼音列/无拼音内容；导出包无拼音；`StoryDetail` 无拼音字段。
- 阅读器与打印视图使用同一个注音器；打印 `rt{display:none}` 时 PDF 不含拼音文本（E2E）。

**H. 打印**

- `buildPrintDocument`：块顺序正确（段落与插图按 `afterParagraph` 交错）；`meta.createdAt` 存在；`includePinyin` 回显；标题/标签/字数正确。
- E2E 导出 PDF：页尺寸 595×842 pt（±1）、页数与 fixture 基线一致、文本含标题/页眉/页脚「第 1 页 / 共 N 页」、拼音开时含已知音节（如 `xuě`）、关时零命中；保存框取消返回 `cancelled` 且不写文件。
- Electron 45.5.0（Chromium 156）内 `@page` margin box 与 `counter(pages)` 探针；失败即回开 09，不静默降级。
- 打印不写故事库、不改设置；失败故事不可打印。
- 手动（非自动化）：系统打印 →「存储为 PDF」与导出 PDF 逐页对比；12pt 拼音不压行；字体回退检查；灰度/真实打印机限制记录。

**I. 安全与应用形态**

- IPC 入参校验：错误类型/长度/枚举/未知键均拒绝；不把堆栈传给渲染进程。
- 自定义协议：合法 URL 返回图片；越界 storyId/文件名、`..`、缺失文件返回 404；渲染进程拿不到绝对路径。
- 单实例：第二次启动聚焦已有窗口；并发写库不发生。
- 启动清扫、DB 失败退出、日志脱敏各有用例。
- 渲染进程 sandbox/contextIsolation/nodeIntegration 配置为代码审查项与 E2E 启动检查项。

### E2E 冒烟路径

1. 临时 userData 启动 → 书架空状态 → 「写新故事」。
2. 选择 6–7 → 随机惊喜 → 观察阶段与插图槽位 → 成品预览（已自动入库）→ 去阅读。
3. 阅读器：切拼音、切字号、切夜间、返回书架；确认偏好恢复。
4. 书架：卡片五字段、标签筛选、筛选空态与清除。
5. 打印：阅读器打印 → 保留拼音 → 导出 PDF（对话框桩到临时路径）→ 断言 PDF；再关拼音重跑；再取消保存框。
6. 换一篇：成品预览 → 换一篇 → 新故事入库，旧篇仍在；避免清单进入文本请求（本地 stub 捕获）。
7. 导出/导入：导出 ZIP → 新 profile 导入 → 计数正确、无覆盖；坏 manifest 整包拒绝。
8. 失败路径：stub 返回不可修复的校验失败 → 失败态 → 修改灵感/重试；stub 图片连续失败 → 重试/跳过出现条件。
9. 设置：写草稿 Base URL/Key/模型 → 文本测试连接成功；图片测试缺确认被拒，带确认发起 1 张。

### 测试前置与既有工件

- 仓库尚无应用代码与测试代码；设计期验证工件是当前唯一的 prior art：
  - 09 的 Edge 158 headless 打印探针（A4 2 页、`@page` margin box、`string-set` 不支持、`break-inside/orphans/widows` 对照）；
  - 07 的 381 字样文与两张示例插图（可作打印/E2E 夹具，图片可缩到小尺寸）；
  - 02 的 58 句拼音语料与错误类型（可作注音器测试的种子）；
  - 04 的 24/24 线框冒烟流程（可作 E2E 路径清单）；
  - 05 的真机图像报告（可作风格模板与响应解析的事实来源）。
- 所有自动化测试不调用真实 AI；真实图像试跑只在用户明确提供密钥并确认花费时进行，密钥不得写入仓库。
- 打印 PDF 断言需要测试侧 PDF 解析器；页尺寸与文本抽取是验收项，不做像素级截图对比（字体平台差异）。

## Out of Scope

- 账号、登录、云同步、多设备。
- TTS 语音朗读；社交分享与评论；多语言界面（仅简体中文）；家长统计面板；原生移动 App。
- 删除故事、编辑故事、全文搜索、分页加载、批量管理。
- 生成中的后台续跑与崩溃恢复；滚动位置持久化；故事修订历史。
- 密钥导出/同步；图片转码与压缩；多窗口。
- 汇编成书、批量打印、系列化故事（地图「Not yet specified」）。
- 应用内独立打印预览页；页码范围/份数/双面 UI（交给系统打印对话框）。
- 内置字体；自定义应用菜单；遥测/分析/自动更新。
- 安装包、代码签名、公证、商店分发（本规格只要求可本地构建运行）。
- v1 参考图风格一致性（列为可选增强，需真机验证与用户授权）。
- 自动化测试中的真实 AI 调用；像素级视觉回归测试。
- 渲染层组件测试层（如未来需要，另行讨论接缝，不在本规格预设）。

## Further Notes

### 1. 已知限制（诚实边界）

- 模型自评分可能虚高；`weakest` 强制具体化 + 本地硬校验只能缓解，不保证完全准确。
- 原创性检查 = 禁用专名表 + 模型自报相似度，不是语义相似度比对。
- 分龄参数是经验标定，需要真实儿童与家长试用校准；楷体长文易读性未做真实用户测试。
- 拼音库存在已知硬伤（地/得、轻声、儿化），需词组级覆盖词典与人工兜底，不追求 100% 正确。
- 跨篇插图风格可能可见漂移；seed 不可复现；v1 参考图路径未真机验证。
- 换一篇的避免清单合规性是提示词约束，本地不硬校验；真实合规性靠提示词与抽查。
- 打印 `@page` 能力必须在 Electron 45.5.0/Chromium 156 内复验；非 macOS 字体回退会改变断行与页数；保留拼音的 PDF 复制文本会混入拼音；系统打印对话框可被用户改写。
- 图片不压缩，库体积随插图线性增长（约 6 MB/张）；导出包随之增大。
- 失败会话只在内存，应用退出即失；不做后台续跑。
- safeStorage 不可用时密钥不落盘；钥匙串失效导致旧密文不可读时视为未配置。
- 导入包中的未知标签/结局形态会按原样显示，不匹配当前 25 标签 chips 或八种结局枚举（仅类型校验的代价）。

### 2. 实现期验收闸门

1. **打印能力**：在 Electron 45.5.0（Chromium 156）内跑 `@page` margin box + `counter(pages)` 探针；失败即回开 09 打印规格，不得静默降级。通过后再做 PDF 断言与真机「存储为 PDF」逐页对比。
2. **拼音打印**：12pt、行高 1.9 下拼音不压行、不与上行碰撞；若不符合，只能在打印规格内调整行高/字号并重新验证；结构性改动需回开 09。
3. **真实图像冒烟**：用户提供百炼密钥并确认花费后，生成 1–2 张图，核对响应路径、风格模板与成本；密钥不得写入任何文件或提交。
4. **安全边界**：用假密钥验证导出包、日志、错误详情零泄露；验证自定义协议拒绝越界路径；验证 sandbox/contextIsolation/nodeIntegration 配置。
5. **数据边界**：验证只存成品（失败/取消/退出无行）、单实例、启动清扫、DB 失败不自动重建。
6. **E2E 冒烟**：书架 → 创作台 → 成品 → 阅读器 → 打印 PDF 全链路通过；打印取消不写文件。

### 3. 需要用户本人处理的事项（不阻塞本规格）

1. **许可证与发布信息**：README 未包含许可证/作者/联系方式；公开发布前需用户指定。
2. **分发形态**：是否要安装包、代码签名、公证、商店分发或自动更新；本规格默认不做，用户可另开范围。
3. **参考图风格一致性**：是否在 v1 之后投入真机验证与额外成本，把「风格锚图参考」纳入实现；本规格默认不做。
4. **真实 API 花费授权**：实现期真实图像冒烟与「测试连接」会产生约 0.2 元/张的费用，需用户提供密钥并明确确认；自动化测试永不调用真实服务。
5. **种子池内容审定**：本规格给出的 24/16/16 词表是推荐内容，可按同等规模替换；若用户有品牌/内容偏好，可在实现前调整。

### 4. 建议的实现顺序（非绑定）

先落 `core` 契约与纯函数（提示词、校验、CJK 计数、种子、注音、打印文档、IPC 类型），再落持久化/IPC/安全适配器，再落生成管线与事件流，再落渲染层四视图，最后落打印与 E2E 冒烟。每一片以可失败的外部行为测试先行，避免先写界面后补契约。