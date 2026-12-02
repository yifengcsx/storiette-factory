# 小故事工坊 v1 实施票索引与切分决策

Status: active
Date: 2026-12-02
Source: [spec.md](spec.md)

本文件是实现票的索引与切分记录，不是工单本身。实施票为 `issues/11-*.md` 至 `issues/32-*.md`，一票一文件；设计票 `issues/01-10` 保持原样。

## 1. 怎么用

- 按 `Blocked by` 顺序推进；被阻塞的票不要开工。
- 每票的 `Status:` 初始为 `ready-for-agent`；完成时在文件底部 `## Comments` 记录 commit 与验证命令，并把状态改为 `resolved`（沿用本仓已完成票的写法）。
- 共享文件单 owner：`src/core/contracts/`、`src/core/story-service/`、`src/main/index.ts`、`src/preload/index.ts` 同一时刻只允许一票修改；需要改契约时先改 11 号票并通知下游。
- 验收命令统一使用 npm scripts；具体票内列出增量命令。
- 真实 AI 调用一律不进入自动化测试；需要真实花费的事项见 [needs-user.md](needs-user.md)。

## 2. 实施票表

| # | 票 | 阶段 | Blocked by | 主要产出 | spec 覆盖 |
|---|---|---|---|---|---|
| 11 | [工程脚手架、core 契约与错误模型](issues/11-project-scaffold-contracts.md) | P0 基础 | 无 | 可构建运行的单窗口 Electron 外壳；core 契约/错误码/IPC 类型/端口接口；日志与 Clock；Vitest | §1、§6.2、§6.3、§6.4（配置面） |
| 12 | [打印能力探针（Electron 45.5.0 / Chromium 156）](issues/12-print-capability-probe.md) | P0 门禁 | 11 | `@page` margin box、`counter(page)/counter(pages)`、`break-inside`、12pt 拼音探针与报告 | §8.3、Further Notes 闸门 1/2 |
| 13 | [提示词体系与用户消息模板](issues/13-prompt-system.md) | P1 纯函数 | 11 | 逐字采用 06 §2 的系统提示词；五种用户消息模板；`prompt_version = 1` | §4.1、§4.2、§4.4、06 §2–3 |
| 14 | [硬校验、CJK 计数与年龄带规则](issues/14-story-hard-validation.md) | P1 纯函数 | 11、13 | JSON 提取、九条硬校验、诊断、软提示、CJK 计数、25 标签/8 结局/禁用专名/年龄带参数 | §4.3、§4.5、§4.6、覆盖 A |
| 15 | [随机惊喜种子与避免清单](issues/15-seed-sampler-avoid-list.md) | P1 纯函数 | 11、13 | 五簇等权采样、最近 5 篇剔除与回退、24/16/16 池、避免清单投影 | §4.7、§4.8、覆盖 C |
| 16 | [拼音注音器](issues/16-pinyin-annotator.md) | P1 纯函数 | 11 | pinyin-pro 3.29.5、词组级覆盖词典、ruby 数据结构、儿化/标点/非汉字 | §9、覆盖 G（注音部分） |
| 17 | [SQLite 迁移、故事仓库与设置存储](issues/17-sqlite-repository-settings-store.md) | P2 适配器 | 11 | better-sqlite3 打开/迁移/备份；三表 schema；StoryRepository；SettingsStore；JSON1 筛选 | §2.1–2.5、覆盖 D |
| 18 | [插图文件存储与启动清扫](issues/18-illustration-store-startup-sweep.md) | P2 适配器 | 11、17 | 临时/成品目录、移动与回滚、孤儿目录清扫、启动清扫函数 | §2.3、覆盖 D（清扫部分） |
| 19 | [文本客户端（OpenAI 兼容）](issues/19-text-client.md) | P2 适配器 | 11 | URL 归一化、仅 `model`/`messages`、120s 超时、Abort、错误映射；本地 stub 测试 | §5.1、覆盖 F（测试连接底层） |
| 20 | [图像客户端（百炼 DashScope）](issues/20-image-client.md) | P2 适配器 | 11 | 提交/轮询/下载、3s 轮询、429 退避、原始字节与 MIME、测试小图；本地 stub 测试 | §5.2、覆盖 F（图片测试底层） |
| 21 | [密钥保管与设置服务](issues/21-secret-cipher-settings-service.md) | P2 适配器 | 11、17、19、20 | safeStorage 密文/内存回退、只写不读、尾号提示；SettingsService 与 SettingsView/Patch | §2.4、§5.1 测试、§5.2 测试、§6.1、ADR-0002、覆盖 F |
| 22 | [库导出/导入归档](issues/22-library-archive-export-import.md) | P2 适配器 | 11、14、17、18 | 版本化 ZIP、manifest 校验、zip-slip 防护、按 id 合并、逐篇事务、重算字数 | §2.6、覆盖 E |
| 23 | [生成管线、会话状态机与成品入库](issues/23-generation-pipeline.md) | P3 编排 | 13、14、15、17、18、19、20、21、22 | StoryService 全部方法；状态机/事件；文本闸门与一次重写；插图并行/重试/跳过；取消；入库；避免清单；`buildPrintDocument` | §3、§4、§6.1、覆盖 B/C |
| 24 | [打印稿视图、打印弹层与 printToPDF/系统打印](issues/24-print-document-and-runner.md) | P3 打印/主进程 | 12、16、23 | A4 打印视图与 `#print-root`、页眉页脚注入、打印弹层、PrintRunner、PDF 参数与取消语义 | §7.6、§8、覆盖 H |
| 25 | [自定义图片协议与路径边界](issues/25-image-protocol.md) | P2 适配器 | 11、18 | `storiette-image://` 特权注册、路径形状校验、404、CSP 允许 | §5.3、§6.4、覆盖 I（协议部分） |
| 26 | [主进程装配、IPC 与 preload 白名单桥](issues/26-ipc-preload-assembly.md) | P3 装配 | 17、18、21、22、23、24、25 | 装配根、15 个 invoke + 1 个事件、入参校验、错误序列化、preload API、DB 失败退出、启动清扫接线、E2E 测试钩子 | §6.2、§6.3、§6.4、覆盖 I |
| 27 | [渲染层外壳与书架](issues/27-renderer-shell-library.md) | P4 界面 | 26、25 | 书架中枢、四视图切换状态、书架卡片/标签筛选/两种空态、响应式 | §7.1、§7.2 |
| 28 | [创作台](issues/28-studio-view.md) | P4 界面 | 27、24 | 输入/生成中/成品预览/失败四态；插图槽位；重试/换一篇/取消；打印入口 | §7.3 |
| 29 | [阅读器](issues/29-reader-view.md) | P4 界面 | 27、16、24 | 排版数值、拼音 ruby、字号三档、夜间、偏好持久化、插图穿插、打印入口 | §7.4、覆盖 G（渲染部分） |
| 30 | [设置页](issues/30-settings-view.md) | P4 界面 | 27、21、22 | 文本/图像配置、两个测试连接、密钥警告、导出/导入结果与刷新 | §7.5 |
| 31 | [E2E 基座与主链路冒烟](issues/31-e2e-happy-path.md) | P5 验收 | 26、28、29、30、24 | Playwright-Electron、临时 userData、文本/图像 stub、对话框桩；E2E 路径 1–6、9；PDF 断言 | Testing Decisions、E2E 路径 1–6/9 |
| 32 | [E2E 失败路径、导入导出与安全/数据边界](issues/32-e2e-edge-security.md) | P5 验收 | 31 | E2E 路径 7、8；坏包/版本/损坏篇；失败/跳过/取消；零密钥泄露；协议越界；单实例/清扫 | Testing Decisions E/I、E2E 路径 7–8、Further Notes 闸门 4/5 |

## 3. 依赖图

按层列出；括号内为 `Blocked by`：

```text
P0  11
P1  12(11)  13(11)  14(11,13)  15(11,13)  16(11)  17(11)  19(11)  20(11)
P2  18(11,17)  21(11,17,19,20)  22(11,14,17,18)  25(11,18)
P3  23(13,14,15,17,18,19,20,21,22)  24(12,16,23)  26(17,18,21,22,23,24,25)
P4  27(26,25)  28(27,24)  29(27,16,24)  30(27,21,22)
P5  31(26,28,29,30,24)  32(31)
```

- 24 的打印视图/弹层先于 IPC 落地：它按 11 的类型实现，运行时接线在 26，完整 UI 链路在 31。
- 同一文件域只有一个 owner：23 独占 `src/core/story-service/`；26 独占 `src/main/index.ts` 与 `src/preload/index.ts`；24 独占 `src/renderer/src/print/` 与 `src/main/print/`。

## 4. spec 覆盖矩阵 → 票

| 覆盖块 | 主票 | 交叉票 |
|---|---|---|
| A 提示词与质量闸门 | 13、14 | 15、23、31 |
| B 管线与会话 | 23 | 19、20、21、31、32 |
| C 种子与去重 | 15 | 23 |
| D 持久化与迁移 | 17 | 18、32 |
| E 导出/导入 | 22 | 30、32 |
| F 设置与密钥 | 21 | 19、20、26、30、32 |
| G 拼音 | 16 | 24、29、31 |
| H 打印 | 12、24 | 23、31、32 |
| I 安全与应用形态 | 11、25、26 | 17、18、32 |
| E2E 冒烟路径 1–9 | 31 | 32 |

## 5. 全局切分决策（推荐方案，已记录）

| # | 决策 | 理由 / 影响 |
|---|---|---|
| DT01 | 实施票编号从 11 续接，不新建 feature 目录，不重排 01–10 | 设计票已占用 01–10 且被 map/spec 引用；新目录会破坏既有链接 |
| DT02 | 一票一文件，头部固定 `Status/Type/Feature/Blocked by/Spec`；完成时 `Status: resolved` + `## Comments` | 遵循 `docs/agents/issue-tracker.md`；resolved 沿用本仓已完成票写法 |
| DT03 | 实现顺序按「core 纯函数 → main 适配器 → StoryService → IPC → 渲染层 → E2E」 | spec §4 建议顺序；共享文件单 owner，减少并行冲突 |
| DT04 | npm + Node 24 + Electron 45.5.0（精确版本）+ TS strict + Prettier；不引入 ESLint、路由、状态库、i18n、组件库 | S1/S2；Prettier 仅开发期，无运行时影响；lint 未在规格要求内 |
| DT05 | better-sqlite3 采用双 ABI 脚本：应用运行前 `@electron/rebuild`，Node 测试前 `npm rebuild better-sqlite3`；`dev`/`test`/`test:e2e` 脚本显式切换 | 原生模块 ABI 不同；避免「测试绿、应用崩」；CI 顺序 unit → E2E |
| DT06 | IPC 入参校验手写，不引入 zod；invoke 线格式统一为 `{ ok: true, data } \| { ok: false, error: ServiceError }`，renderer 用 `call()` helper 解包 | 15 个通道、规则集中且中文错误文案需要可控；Error 自定义字段跨 contextBridge 不可靠，envelope 可测且不丢 code/details |
| DT07 | `storiette-image://` URL 由 core 纯函数 `storyImageUrl(storyId, fileName)` 生成；core 不接触绝对路径 | `StorySummary.coverUrl`/`PrintDocument` 需要 URL；纯函数可在 fake 测试中使用 |
| DT08 | `ImageClient` 构造注入 `baseUrl` 与 `sleep`；仅 `STORIETTE_E2E=1` 时 main 用 `STORIETTE_IMAGE_BASE_URL` 覆盖；E2E 用 `STORIETTE_USER_DATA_DIR` 在 app ready 前重定向 userData | 满足 spec「仅测试构建可覆盖」与「启动临时 userData」；不构成业务分支 |
| DT09 | ZIP 用 `yazl` + `yauzl`；测试侧 PDF 解析用 `pdfjs-dist`（devDependency） | 纯 JS、无原生 ABI；PDF 页尺寸/文本抽取都需要 |
| DT10 | 随机惊喜采样注入 `rng: () => number`；故事/生成 id 用 `crypto.randomUUID()`，测试视为不透明字符串 | 采样需要确定性测试；UUID 不值得为测试强行注入 |
| DT11 | 日志为 JSON Lines，写控制台与 `<userData>/logs/main.log`，5 MB 轮转一份；统一脱敏 `Authorization`、`apiKey`、`enc:v1:`、完整请求体 | S17；便于 grep 与自动化零泄露断言 |
| DT12 | 持久化时间 ISO UTC；界面日期用 core 纯函数按本机时区手工格式化 `YYYY-MM-DD`，不依赖 locale | S22；避免 `Intl` 输出的区域差异 |
| DT13 | 渲染层不引入状态库：`App` 持有当前视图、选中故事与 `libraryVersion`；设置页导入成功后 bump 版本触发书架重取 | 单窗口四视图，状态很小；符合「不引入全局状态管理库」 |
| DT14 | 打印拆分：`StoryService.buildPrintDocument`（纯投影）在 23；A4 视图/弹层/`PrintRunner` 在 24；`print:run` handler 在 26；完整链路 E2E 在 31 | 避免 24 反向依赖 IPC；保证纯投影可先测 |
| DT15 | 系统提示词逐字采用 06 §2；测试只断言结构标记（12 红线/25 标签/8 结局/JSON/自检）与「不含典型冲突设定示例」，不在票里复制全文 | 06 是唯一文本来源；复制全文会产生双源漂移 |
| DT16 | 测试夹具复用 07 的 381 字样文/示例图、02 的拼音语料、05 的响应事实；图片缩到小尺寸入 `tests/fixtures/`；不提交真实密钥或 05 的临时签名 URL | spec Testing Decisions；控制仓库体积与泄露风险 |
| DT17 | 自动化测试零真实 AI：文本/图像走本地 Node `http` stub；E2E 用对话框桩；真实图像冒烟只在用户授权下人工执行 | S21、Further Notes 闸门 3 |
| DT18 | 不新增渲染层组件测试层；纯函数单测 + Playwright-Electron；不断言私有方法、SQL 文本、CSS 类名 | spec Testing Decisions；例外是产品承诺类外部协作断言（如文本闸门未过时图像零调用） |
| DT19 | 不添加 LICENSE/作者/联系方式；不添加安装包/签名/公证/自动更新；这两类等用户决定 | spec Further Notes §3 的 U1/U2；见 needs-user.md |
| DT20 | 23 号票是核心大票，建议单 owner 连续完成；其余票不得并行修改 `src/core/story-service/` | 状态机与入库顺序强耦合，拆成两票会引入半成品接口 |

## 6. 跨票验收闸门

| 闸门 | 票 | 说明 |
|---|---|---|
| 打印能力探针 | 12 | 失败即回开 09 打印规格，不得静默降级；24 不得在探针失败时开工 |
| 拼音打印不压行 | 24、31 | 12pt / 行高 1.9 下验证；结构性调整回开 09 |
| 真实图像冒烟 | [needs-user.md](needs-user.md) U4 | 用户提供密钥并确认约 0.2 元/张；不写入仓库 |
| 安全边界零泄露 | 21、22、26、32 | 假密钥验证导出包/日志/错误详情零命中；协议越界 404；sandbox 配置 |
| 数据边界 | 17、18、23、32 | 只存成品、单实例、启动清扫、DB 失败不重建 |
| E2E 全链路 | 31、32 | 书架→创作台→成品→阅读器→打印 PDF；失败与导入导出路径 |
| 人工打印对比 | 24 完成后的发布候选 | macOS「存储为 PDF」与导出 PDF 逐页对比；非 macOS 字体回退另记 |

## 7. 需要用户本人拍板

见 [needs-user.md](needs-user.md)。五项均不阻塞实施票开工；未拍板时按该文件的推荐默认执行，拍板后如需变更，另开票覆盖，不静默改已实现行为。

## 8. 风险与开放项

- Electron 45.5.0 的可用性：11 号票安装失败时停下报告，不允许静默降级到其他版本（S2）。
- better-sqlite3 双 ABI：17 号票必须先跑通 `npm test` 与 Electron 启动两条路径，再写仓储逻辑。
- 提示词逐字复制：13 号票是高风险文本搬运票，验收必须按 06 §2 结构逐项核对，不靠人工印象。
- 打印 Chromium 能力：12 号票是硬门禁，未通过前不写 24。
- 真实模型合规性：避免清单、原创性、自评分虚高均属已知限制，自动化只覆盖可判定规则。
- 导入包来自未来版本：只按 `format_version` 拒绝，未知字段忽略；标签/结局只做类型校验（S16）。