# 08 数据模型与 IPC 契约

Type: grilling
Status: resolved
Blocked by: 04, 06

## Question

确定故事库的数据模型、设置模型与渲染进程↔主进程的 IPC 契约（`StoryService` 接口的落地形态）。

需要定夺：

1. **Story 实体字段**：id、标题、正文、主题标签、插图列表（场景/路径/图注）、来源（灵感/随机）、生成参数快照（模型名、时间）、生成状态、版本；哪些字段派生不落库（如拼音）。
2. **生成状态机**：生成中 / 插图中 / 成品 / 失败 的合法转移；失败恢复与部分产出（只有文没有图）如何处理。
3. **设置模型**：OpenAI 兼容三项、百炼密钥、字号偏好；密钥的加密存储（safeStorage）与迁移策略。
4. **IPC 契约**：`StoryService` 每个方法的入参/出参/错误形态（generate / save / list / load / export / import / buildPrintDocument），流式进度如何上报。
5. **导出/导入包格式**：JSON 结构 + 图片目录布局；版本字段与向前兼容。
6. 与票 06 的 JSON schema、票 04 的状态呈现对齐。

## 产出

数据模型定义 + 接口契约表（含错误码），作为 spec 的实现决策素材。术语以 `GLOSSARY.md` 为准。

## Answer

（2026-12-02，grilling + domain-modeling。**按用户授权采用推荐方案**：以下 D1–D20 均为 PM 按推荐答案决定并记录，未改动 04/06/07 已拍板内容。经逐项审查，**没有必须由用户本人拍板的遗留决策点**；影响面最大的四个默认项列在 §8，供用户知悉，可随时推翻重开本票。）

### 0. 决议速览

| # | 主题 | 决定 |
|---|---|---|
| D1 | Story 实体 | 只落成品必需字段；拼音、封面、插图数、年龄带文案均派生不落库；故事无修订号 |
| D2 | 存储形态 | `stories` + `story_illustrations` + `settings` 三表；段落/标签/自检用 JSON 列；标签筛选走 SQLite JSON1 |
| D3 | 持久化边界 | 只在「成品」时写入故事库；失败、取消、退出都不落库；故事表没有 status 列（ADR-0001） |
| D4 | 生成会话 | 内存状态机 `generating → validating →(rewriting)→ illustrating → done/failed`；同一时刻仅一个会话 |
| D5 | 部分产出 | 成品要求 ≥1 张可用插图（规划仍为 2–4）；0 张 → 整篇失败，只重试插图，不保存纯文字版 |
| D6 | 插图重试 | 用户手动重试；同一张连续失败 2 次后「跳过」才可选；最后一张不可跳过（UI 约束） |
| D7 | 设置模型 | 文本三项、百炼密钥、阅读器三项、上次年龄带；键值表，类型与默认值见 §3 |
| D8 | 密钥安全 | safeStorage 加密落盘、只写不读、尾号提示、无明文回退、永不导出（ADR-0002） |
| D9 | 测试连接 | 文本用草稿值发最小调用；图片真实生成 1 张小图（约 0.2 元），必须显式确认花费 |
| D10 | 服务接缝 | `StoryService` 仍是唯一 AI 编排接缝；`save` 仅内部；`SettingsService` 只做设置存取与连通性测试 |
| D11 | IPC 形态 | 14 个白名单通道 + 1 个单向事件通道；主进程校验一切入参；错误统一 `{code,message,details?}` |
| D12 | 图片访问 | 渲染进程只拿 `storiette-image://<storyId>/<file>` 自定义协议 URL，不拿绝对路径 |
| D13 | 导出格式 | 单一 ZIP：`manifest.json` + `images/<storyId>/<file>`；`format_version: 1`；不含设置与密钥 |
| D14 | 导入语义 | 按 id 合并且永不覆盖：已存在即跳过；逐篇事务；manifest 级损坏则整包不导入 |
| D15 | 兼容策略 | 导入接受 `format_version = 1`，拒绝更高版本；未知字段忽略；DB 迁移用 `PRAGMA user_version` |
| D16 | 阅读器偏好 | 字号三档、夜间、拼音显隐落库恢复；滚动位置不持久化 |
| D17 | 窗口 | 最小 880×600（04 建议值，本票定案）；单窗口、单实例锁 |
| D18 | 提示词常量 | 放 core 的静态 TS 常量并带 `prompt_version`，随代码版本管理，不入库、不进设置 |
| D19 | 去重查询 | 「最近 5 篇」= 按 `created_at DESC` 取 5 条，字段 title/one_liner/main_tag/ending_form；失败故事天然不在库 |
| D20 | 范围 | v1 不做删除/编辑/搜索/分页/后台续跑/崩溃恢复/密钥导出（详见 §7） |

### 1. 故事实体与 SQLite schema

#### D1 Story 字段（落库）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | TEXT PK | UUID v4（`crypto.randomUUID()`），跨导出/导入稳定 |
| `created_at` | TEXT | ISO 8601 UTC，成品完成时刻；书架排序键 |
| `age_band` | TEXT | `6-7` / `8-10`（06 决议：用户选择值） |
| `mode` | TEXT | `surprise` / `inspiration`（换一篇仍是这两种之一，不是独立模式） |
| `inspiration` | TEXT NULL | 灵感原文（≤100 字）；仅 inspiration 模式；换一篇（同一灵感）需要它 |
| `seed_json` | TEXT NULL | 随机惊喜种子 `{main_tag, character, scene, object}`；灵感模式为 NULL |
| `title` | TEXT | 标题 |
| `one_liner` | TEXT | 一句话梗概，换一篇去重必需（06 交接） |
| `paragraphs_json` | TEXT | 段落字符串数组（3–12 段） |
| `visual_anchor` | TEXT | 视觉锚全文，插图一致性与未来重画所需 |
| `main_tag` | TEXT | 主标签（1 个，25 库内） |
| `sub_tags_json` | TEXT | 辅标签数组（1–3 个，有序） |
| `ending_form` | TEXT | 八种结局形态之一，去重消费 |
| `word_count` | INTEGER | 按 CJK 汉字计数（06 口径），书架卡片显示用 |
| `text_model` | TEXT | 生成时文本模型名快照 |
| `image_model` | TEXT | 生成时图像模型名快照（v1 恒为 `wan2.7-image`） |
| `prompt_version` | TEXT | 提示词常量版本，诊断用 |
| `self_check_json` | TEXT | 四维自检全文；仅诊断，不展示、不进 IPC 详情 |

**派生不落库**：拼音（02/GLOSSARY：不持久化，阅读与打印时由 core 注音器重算）、封面（`scene_index` 最小的插图）、插图数量（JOIN 派生）、年龄带文案（UI 映射）、书架卡片投影、避免清单（查询派生）。

**版本**：故事没有修订号（v1 无编辑）；版本只有两级——DB schema 版（`PRAGMA user_version`）与导出包格式版（`manifest.format_version`）。

#### D2 存储形态

- `paragraphs`、`sub_tags`、`seed`、`self_check` 用 JSON 文本列，不拆段表/标签表：数据量小、整体读写、无跨故事聚合需求。
- 标签筛选用 SQLite JSON1：`main_tag = ? OR EXISTS (SELECT 1 FROM json_each(stories.sub_tags_json) WHERE value = ?)`；不建 `story_tags` 表。
- 标签/结局枚举不做 DB CHECK：25 标签库与八种结局属于 06 的创作规则，会演进；校验留在 core（06 §4.1），避免迁移改约束。
- SQLite 由 main 进程独占访问（better-sqlite3），渲染进程不碰 DB。

#### D3 插图（`story_illustrations`）

| 字段 | 说明 |
|---|---|
| `story_id` | FK → stories(id)，`ON DELETE CASCADE`（为将来删除预留） |
| `scene_index` | 0 起，规划顺序；主键组成 |
| `after_paragraph` | 1 起，插图插入锚点（06 要求严格递增且互不相同） |
| `description` | 场景描述原文，保留作溯源与未来重画 |
| `file_name` | 相对 `illustrations/<storyId>/` 的文件名；保存原始字节，扩展名按响应 MIME（当前实测 PNG） |

- 只存「可用」插图；被跳过的场景不落行（描述随会话丢弃）。成品可落 1–4 张（规划 2–4，跳过会减少，04 已确认「使用其余可用插图」）。
- 主键 `(story_id, scene_index)`；另加 `UNIQUE (story_id, after_paragraph)` 把 06 的锚点互异规则落到库层。

#### D4 DDL 草稿（v1 初始迁移）

```sql
PRAGMA user_version = 1;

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

#### D5 路径、连接与维护

- DB：`<userData>/library.db`；启动时 `journal_mode=WAL`、`foreign_keys=ON`。
- 插图：`<userData>/illustrations/<storyId>/<file>`；生成中临时文件放 `<userData>/tmp/generations/<generationId>/<sceneIndex>.<ext>`。
- 成品写入顺序：先把临时图移到最终目录，再在单个事务里插 `stories` + `story_illustrations`；DB 失败则删掉刚移入的目录。
- 启动清扫：清空 `tmp/generations/`；删除没有对应 story 行的孤儿插图目录（崩溃残留）。
- 迁移：有序 `Migration[]` + `PRAGMA user_version`；只进不退；从 v2 起，执行前把 DB 复制为 `library.db.bak-v<old>`。
- 单实例锁（`app.requestSingleInstanceLock()`）：避免两个进程各持一个生成会话、并发写同一库。

### 2. 生成会话状态机（D4–D6）

#### 状态与合法转移

会话是内存对象，不是数据库行；状态：`generating → validating → (rewriting) → illustrating → done | failed | cancelled`。

| 阶段 | 含义 | 出口 |
|---|---|---|
| `generating` | 一次文本调用（06：单次返回正文+自检） | 成功 → `validating`；传输/服务错误 → `failed(stage=text)` |
| `validating` | 本地硬校验（06 §4.1） | 通过 → `illustrating`；不过 → `rewriting` |
| `rewriting` | `validating` 的子状态，带诊断自动重写 1 次（06） | 再校验：过 → `illustrating`；不过 → `failed(stage=validation)` |
| `illustrating` | 2–4 张插图并行；逐张状态 `pending/generating/ready/failed/skipped` | 全部场景已决且 ready ≥1 → `done`；ready = 0 → `failed(stage=illustration)` |
| `done` | 已入库，发 `done` 事件（含 StorySummary），会话销毁 | 终态 |
| `failed` | 保留会话与诊断供重试；不落库 | 重试或取消 |
| `cancelled` | 已中止并清理临时文件 | 终态 |

- 文案映射沿用 06：`generating`＝正在创作…、`validating`＝正在自检…、`rewriting`＝正在修改…、`illustrating`＝正在画插图…；`rewriting` 不新增顶层状态。
- 文本闸门通过前不调用图像 API（06 硬规则）；图像调用固定 `n:1`、`size:"2048*1536"`（03/05）。
- 生成开始时快照文本配置（baseUrl/model/key）与图像 key；中途改设置不影响本次会话。
- 同一时刻只允许一个会话；已有会话时 `generate` 返回 `E_BUSY`（失败态也需先取消/丢弃再开新篇）。

#### 命令与失败恢复

| 命令 | 允许时机 | 行为 |
|---|---|---|
| `generate(input)` | 无会话 | 建会话；开始文本阶段；返回 `generationId` |
| `retryGeneration(id)` | `failed` | `stage=text` → 同输入重跑文本；`stage=validation` → 同输入+上次诊断重跑文本（06 §4.3）；`stage=illustration` → 保留已验文本，只重跑无图场景 |
| `retryIllustration(id, sceneIndex)` | `illustrating` 且该场景 `failed` | 该张 attempt+1，重新生成；不影响其他场景 |
| `skipIllustration(id, sceneIndex)` | `illustrating` 且该场景连续失败 ≥2 | 置 `skipped`；全部场景已决时按 ready 数结算 |
| `cancelGeneration(id)` | 任意非终态（`failed` 也可） | 中止在途请求、删临时目录、发 `cancelled`；离开创作台前由 UI 确认后调用 |

- **部分产出**：文本已通过、插图部分可用 → 成品；只有文没有图 → 失败（不保存文字版）。理由：地图/词汇表把「2–4 张插图」写进故事定义，纯文字成品不符合产品承诺；已验文本保留在会话里，重试只重画，不重复花文本 token。
- **最后一张不可跳过**：只剩一张没有可用插图时，UI 不提供「跳过」（只留重试/取消），避免用户点完跳过才发现整篇失败。跳过按钮的出现条件以服务端 `attempt ≥ 2` 为准，UI 只是不展示。
- **离开/退出**：创作台返回、应用退出 → 取消并清理；崩溃/断电 → 会话丢失（ADR-0001），下次启动清扫临时目录与孤儿图。
- 失败故事不进避免清单（06 已定；库里根本没有该行）。

#### 事件负载（main → renderer，单向）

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

事件只承载进度与结果；成品详情由 `done` 后调 `load(storyId)` 获取。无 token 级流式文本（06 是单次调用）。

### 3. 设置模型与密钥安全（D7–D9）

#### 设置键、类型与默认值（`settings` 表）

| key | 值 | 默认 | 说明 |
|---|---|---|---|
| `text.baseUrl` | 字符串 | `''` | OpenAI 兼容接口 Base URL |
| `text.model` | 字符串 | `''` | 模型名，用户填写，不预设 |
| `text.apiKey` | `enc:v1:<base64>` | 无 | 加密密文，见 D8 |
| `image.dashscopeApiKey` | `enc:v1:<base64>` | 无 | 百炼 DashScope Key；模型固定 `wan2.7-image` |
| `reader.fontSize` | `s` / `m` / `l` | `m` | 21/24/28px（07） |
| `reader.nightMode` | `0` / `1` | `0` | 手动暖暗色，记住上次（07） |
| `reader.pinyinVisible` | `0` / `1` | `1` | 拼音显隐，记住上次 |
| `studio.lastAgeBand` | `6-7` / `8-10` | `6-7` | 记住上次年龄带（06） |

不落设置：当前模式（每次从创作台选择）、滚动位置（v1 不持久化）、窗口尺寸、测试连接结果。

#### D8 密钥规则（ADR-0002）

- 加密：main 进程用 Electron `safeStorage.encryptString`，密文 Buffer 以 base64 存入 `text.apiKey` / `image.dashscopeApiKey`，值前缀 `enc:v1:`（给未来换方案留判别位）。
- **只写不读**：渲染进程永远拿不到明文或密文；`settings:get` 只返回 `{configured, hint}`，`hint` 为可读时的尾 4 位（如 `…ab12`）。
- 更换：`settings:update` 传新明文即整体覆盖；传 `null` 清除；不传保持原值。任何日志、错误、导出包都不含密钥或请求头。
- **无明文回退**：`safeStorage.isEncryptionAvailable() === false` 时密钥只存内存，本次会话可用，退出即失；`settings:get` 返回 `secretStorage: 'unavailable'`，设置页常驻警告。
- **解密失败**（换机器/钥匙串重置）：视为未配置，返回 `warning: 'unreadable'`，提示重新输入；旧密文保留到被覆盖。
- 导出/导入永不包含密钥（D13/D14）。

#### D9 测试连接（04 的设置页按钮）

- `settings:test-text`：入参可带草稿 `{baseUrl?, model?, apiKey?}`，缺省回退已保存值；缺项 → `E_CONFIG_MISSING`。发一次最小文本调用（不写库、不建会话），返回 `{ok, latencyMs, message?}`；网络/服务错误不抛异常，`ok:false` + 脱敏消息。
- `settings:test-image`：入参 `{apiKey?, acknowledgeCost: true}`；缺 `acknowledgeCost` → `E_INVALID_INPUT`。用固定提示词真实生成 **1 张**小图（最小可用尺寸，如 768×768；约 0.2 元，可能消耗北京地域免费额度），只验证提交+任务成功，不下载、不入库、不落盘。结果同上。
- UI 必须在调用前确认「将生成 1 张测试图，约 0.2 元（以控制台计费为准）」。

### 4. StoryService 与 IPC 契约（D10–D12）

#### D10 服务边界与依赖注入

- `StoryService`（core，唯一 AI 编排接缝）：`generate / retryGeneration / retryIllustration / skipIllustration / cancelGeneration / save / list / load / exportLibrary / importLibrary / buildPrintDocument`。其中 `save` 是管线内部方法（成品落库），**不暴露 IPC**。
- `SettingsService`（core）：`get / update / testText / testImage`。它是薄存取服务，不编排故事管线，因此不破坏地图「单一应用级接缝」的约束。
- 注入依赖（测试全用 fake，对应 06 验收）：`TextClient`、`ImageClient`、`StoryRepository`、`SettingsStore`、`IllustrationStore`、`SecretCipher`、`Clock`、`PinyinAnnotator`、`Logger`。具体网络/文件实现只在 main 装配。
- IPC 契约类型定义放 core 共享模块（如 `src/core/ipc/`），main / preload / renderer 共同引用；core 不依赖 electron。

#### D11 IPC 通道表

| 通道 | 方向/方式 | 入参 | 出参 | 主要错误 |
|---|---|---|---|---|
| `story:generate` | invoke | `GenerateInput` | `{generationId}` | E_BUSY、E_CONFIG_MISSING、E_INVALID_INPUT |
| `story:retry-generation` | invoke | `{generationId}` | `void` | E_NOT_FOUND、E_INVALID_STATE |
| `story:retry-illustration` | invoke | `{generationId, sceneIndex}` | `void` | E_NOT_FOUND、E_INVALID_STATE |
| `story:skip-illustration` | invoke | `{generationId, sceneIndex}` | `void` | E_NOT_FOUND、E_INVALID_STATE |
| `story:cancel-generation` | invoke | `{generationId}` | `void` | E_NOT_FOUND |
| `story:list` | invoke | `{tag?: string}` | `StorySummary[]` | E_DB |
| `story:load` | invoke | `{storyId}` | `StoryDetail` | E_NOT_FOUND、E_DB |
| `library:export` | invoke | 无（主进程弹保存框） | `{status:'cancelled'} \| {status:'done', filePath, storyCount, illustrationCount}` | E_EXPORT_IO、E_DB |
| `library:import` | invoke | 无（主进程弹打开框） | `{status:'cancelled'} \| {status:'done', imported, skipped, failed, warnings: string[]}` | E_IMPORT_FORMAT、E_IMPORT_VERSION、E_IMPORT_IO |
| `story:build-print-document` | invoke | `{storyId, includePinyin: boolean}` | `PrintDocument` | E_NOT_FOUND、E_DB |
| `settings:get` | invoke | 无 | `SettingsView` | E_DB |
| `settings:update` | invoke | `SettingsPatch` | `SettingsView` | E_INVALID_INPUT、E_DB |
| `settings:test-text` | invoke | `TextTestInput` | `TestResult` | E_CONFIG_MISSING、E_INVALID_INPUT |
| `settings:test-image` | invoke | `{apiKey?, acknowledgeCost: true}` | `TestResult` | E_CONFIG_MISSING、E_INVALID_INPUT |
| `story:generation-event` | send（main→renderer） | `GenerationEvent` | — | — |

关键载荷：

```ts
interface GenerateInput {
  ageBand: '6-7' | '8-10'
  mode: 'surprise' | 'inspiration'
  inspiration?: string   // inspiration 模式必填，trim 后 1–100 字；surprise 模式忽略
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
  meta: { ageBand: '6-7' | '8-10'; tags: string[]; wordCount: number }
  includePinyin: boolean
  blocks: Array<
    | { kind: 'paragraph'; paragraphIndex: number; text: string }
    | { kind: 'illustration'; sceneIndex: number; afterParagraph: number; url: string }
  >
}
```

- `StoryDetail` 不返回 `one_liner / ending_form / visual_anchor / seed / self_check`：这些是去重、溯源与诊断数据，UI 不需要；`inspiration` 要返回，供「换一篇（同一灵感）」。
- `settings:get` 返回 `{text:{baseUrl, model, key:{configured, hint, warning?}}, image:{model:'wan2.7-image', key}, reader:{fontSize, nightMode, pinyinVisible}, studio:{lastAgeBand}, secretStorage:'available'|'unavailable'}`；`settings:update` 的 `SettingsPatch` 对密钥用 `string | null`（null＝清除）。
- preload 只暴露 `window.storiette` 白名单：上述 14 个方法 + `onGenerationEvent(cb)`（返回退订函数）。`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；无 `remote`。
- 导出/导入的文件对话框只在 main 打开；渲染进程不能传任意路径（避免越权读写）。导出/导入只操作已持久化的故事库，可随时进行，不受生成会话影响。

#### 错误模型（含错误码）

统一形状：`{ code, message, details? }`；`message` 为中文可展示文案；跨 IPC 不传堆栈；main 本地日志脱敏（不含密钥、Authorization、完整请求体）。

| code | 触发 |
|---|---|
| `E_INVALID_INPUT` | IPC 载荷不合形、灵感为空/超 100 字、图片测试缺 `acknowledgeCost` |
| `E_NOT_FOUND` | storyId / generationId 不存在或会话已终止 |
| `E_BUSY` | 已有进行中或失败的生成会话 |
| `E_INVALID_STATE` | 在当前会话状态调用不允许的命令（如非 failed 重试、attempt<2 跳过） |
| `E_CONFIG_MISSING` | 生成或测试缺配置；`details.missing` 列键名（如 `['text.baseUrl','text.apiKey']`） |
| `E_TEXT_API` | 文本接口网络/鉴权/服务错误（含脱敏后的状态码与提供方消息） |
| `E_VALIDATION_FAILED` | 自动重写后仍未过 06 硬校验；`details.issues` 为诊断列表 |
| `E_ILLUSTRATION_FAILED` | 全部插图不可用（ready = 0） |
| `E_CANCELLED` | 对已取消会话执行操作 |
| `E_DB` | SQLite 读写/迁移失败 |
| `E_EXPORT_IO` | 导出写文件/打包失败 |
| `E_IMPORT_IO` | 导入解包/读文件/复制插图失败 |
| `E_IMPORT_FORMAT` | ZIP 结构、manifest 或故事对象不合法 |
| `E_IMPORT_VERSION` | `format_version` 高于当前支持 |
| `E_INTERNAL` | 未预期异常（对外不暴露细节） |

#### D12 图片访问协议

- 注册自定义协议 `storiette-image://<storyId>/<fileName>`；main 只把该 scheme 解析到 `<userData>/illustrations/` 下，校验 storyId 与文件名的白名单形状，越界/缺失返回 404。
- 渲染进程的封面、阅读器、打印窗口都用该 URL；不接收绝对文件路径，也不开 `file://` 任意读。
- 保存原始响应字节（05 实测 PNG 2048×1536，约 5.9 MB/张），v1 不转码、不压缩；磁盘占用按约 6 MB/张估算。

#### 安全基线（实现期必须满足）

- 主进程校验所有 IPC 入参（类型/长度/枚举）；SQL 全用 prepared statement；不拼接 SQL。
- 不向渲染进程发送密钥、密文、绝对路径、堆栈；日志不含 Authorization。
- 导出/导入路径由 main 的对话框决定；ZIP 解包做 zip-slip 防护（拒绝绝对路径、`..`、反斜杠越界）。
- 单实例锁；启动清扫临时与孤儿文件。

### 5. 导出/导入包格式（D13–D15）

#### 包布局与 manifest

单一 ZIP（默认文件名 `storiette-library-YYYYMMDD.zip`）：

```
manifest.json
images/<storyId>/<sceneIndex>.<ext>
```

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

- 导出范围：全部故事 + 全部插图；**不含设置与任何密钥**；不含生成中的会话（本来就不存在）。
- 写入策略：先写临时文件再原子改名；用户取消保存框 → `{status:'cancelled'}`，不是错误。
- ZIP 实现要求：纯 JS、无原生 ABI 依赖、可流式（建议 `yazl` + `yauzl` 或等价物）；导入必须校验条目路径。

#### 导入语义

- main 弹打开框 → 解包到临时目录 → 读取 manifest → 校验 `format_version`：缺失/非法 → `E_IMPORT_FORMAT`；`> 1` → `E_IMPORT_VERSION`；整包 manifest 级失败时**不导入任何故事**。
- 按 id 合并：库中已存在同 id → 跳过（`skipped++`，不覆盖、不合并）；不改变现有数据。
- 逐篇事务：校验故事对象 → 复制插图到 `illustrations/<id>/` → 事务插入 `stories` + `story_illustrations`；任一步失败 → 回滚该篇、删除已复制文件、`failed++` 并把原因加入 `warnings`；继续下一篇。
- 未知字段忽略（向前兼容）；缺少可选字段用默认值；缺少必需字段/图片缺失 → 该篇 failed。
- 导入不触碰设置与密钥；导入后书架需刷新（渲染进程按调用结果重新 `list`）。

### 6. 与 04/06/07/02 的对齐

- **04**：创作台状态流、插图失败「重试→连续 2 次后可跳过」、设置页两个「测试连接」、导出/导入入口、最小窗口 880×600 全部落到契约；生成失败态的重试/修改灵感/前往设置分别对应 `retryGeneration` / 返回输入 / `E_CONFIG_MISSING` 引导。
- **06**：`age_band` 与 `one_liner` 落库；`self_check` 落库仅诊断；最近 5 篇查询与避免清单组装在服务内部；状态事件 `generating/validating/rewriting/illustrating/done/failed`；硬校验诊断随会话保留供手动重试；提示词常量在 core 且带版本；`max_tokens/response_format/seed/temperature` 不进默认请求（06 验收 A）。
- **07**：字号三档、夜间模式、拼音显隐落库恢复；题头元信息「年龄带 · 主题标签 · 字数」由 StoryDetail 提供；插图无图注；阅读器插图按 `afterParagraph` 插入；打印始终浅色由 09 渲染层负责。
- **02**：拼音不进 DB、不进导出包；注音器是 core 纯函数，阅读器与打印稿共用；打印的 `rt` 开关由 09 细化。
- **03/05**：图片 URL 24 小时失效 → ImageClient 在会话内即取即存；固定 `n:1`、`size:"2048*1536"`、`watermark:false`；当前实测 PNG 2048×1536。

### 7. 明确不做与已知限制

- v1 不做：删除故事、编辑故事、全文搜索、分页、批量管理（地图雾区）；不做生成中后台续跑/崩溃恢复（ADR-0001）；不做滚动位置持久化；不做故事修订号/版本历史；不做密钥导出/同步；不做图片转码压缩（原样约 6 MB/张）；不做多窗口。
- 已知限制：失败会话只在内存，应用退出即失；自检分数可能虚高（06 已知限制），落库仅作诊断；safeStorage 不可用时密钥不落盘；ZIP 全量导出体积随插图线性增长（100 篇约 1–2 GB）。
- 兼容：DB schema 用 `PRAGMA user_version` 演进；导出格式只认 `format_version`，未知字段忽略，更高版本拒绝导入。

### 8. 用户决策点与重要默认

**没有必须由用户本人拍板的问题**；以下四项影响面相对大，均按用户授权采用推荐方案，供用户知悉（如不同意可推翻重开本票）：

1. **零可用插图 → 整篇失败**，不保存纯文字版；已验文本保留，重试只重画（理由：故事定义含 2–4 张插图；重复文本调用浪费 token）。
2. **图片「测试连接」会真实花费约 0.2 元/次**（或消耗免费额度），以 `acknowledgeCost` + UI 确认双重把关；文本测试只发最小调用。
3. **密钥无明文回退**：OS 加密不可用时只存内存、每次启动重输；换取密钥永不落明文。
4. **离开创作台即取消生成**（确认后），不做后台继续；避免无主会话与看不见的花费。

### 9. 本次同步的工件

- `GLOSSARY.md`：新增「生成会话」「故事记录」「库导出包」三条术语。
- `docs/adr/0001-persist-only-finished-stories.md`、`docs/adr/0002-api-keys-encrypted-write-only.md`：两项架构性决定。
- `map.md` 的 Decisions so far：追加本票要点。