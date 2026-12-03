# 30 设置页

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 27、21、22
Spec: [spec.md](../spec.md) §7.5、§5.1–5.2
Phase: P4 界面

## 目标

实现设置页：文本接口三项配置与测试连接、百炼图像密钥与模型固定、两个测试连接的草稿/花费确认、密钥只写不读的展示、数据管理导出/导入与结果反馈。

## 范围

**做**

- `src/renderer/src/views/Settings.tsx`：
  - 两节：文本接口（Base URL / API Key / 模型名 + 测试连接）；百炼图像（密钥 + 模型固定 `wan2.7-image` + 测试连接）。
  - API Key 字段不回显明文/密文；已配置时占位显示尾号提示（如「已配置（…ab12）」）；输入新值即整体覆盖；提供显式清除（写 `null`）。
  - 「保存」按钮显式提交文本与图像配置；阅读器偏好与上次年龄带由各自交互即时保存，不依赖本页保存。
  - 「测试连接」使用当前草稿值或已保存值，不写库、不建会话：
    - 文本：可带草稿 `{ baseUrl, model, apiKey }`；缺项显示缺哪项；成功显示延迟。
    - 图片：先弹花费确认「将生成 1 张测试图，约 0.2 元（以控制台计费为准）」；用户确认后才调用 `settings:test-image` 且 `acknowledgeCost: true`；取消不发请求。
  - `secretStorage` 不可用或密钥不可读时的常驻警告：
    - 不可用：密钥只存内存、每次启动需重输；
    - 不可读：视为未配置并提示重新输入。
  - 数据管理：导出故事库 / 导入故事库；展示导出的故事数、插图数、目标路径；导入的 `imported / skipped / failed / warnings`；失败展示中文错误。
  - 取消保存/打开对话框不是错误；不显示为失败。
  - 导入成功后通知 App bump `libraryVersion`（书架刷新）。
- 表单校验：Base URL 仅 http/https；模型名非空；密钥不能为空（清除用显式按钮）；错误就地显示，不提交。
- 测试：E2E 路径 9（设置）与 7（导入导出）分别在 31/32。

**不做**

- 不做设置存储/加密（21）、归档实现（22）、IPC（26）。
- 不做安装包/自动更新/许可证设置（U1/U2）。
- 不做百炼 Base URL/模型选择（固定，不暴露）。
- 不做测试结果持久化。
- 不做阅读器偏好控件（阅读器内即时保存）。

## 本票决定（推荐方案）

1. **草稿与已保存分离**：表单本地 state 初始化自 `settings:get`；测试连接用当前草稿；保存才写库。
2. **密钥写入语义**：输入框为空且未点清除 → 不提交该字段（保持）；输入新值 → 提交字符串；点「清除」→ 提交 `null`；不把已存密文回填输入框。
3. **尾号提示只读**：`hint` 由后端返回；前端不计算、不请求完整密钥。
4. **图片测试确认用应用内弹层**：可控、可 E2E、可显示花费文案；确认后才带 `acknowledgeCost`；取消不发请求。
5. **导入后刷新**：设置页调用 App 传入的 `onLibraryChanged`；不直接操作书架 state（DT13）。
6. **测试结果不落库**：只在当前页面显示；离开页面即消失。
7. **错误展示**：`E_CONFIG_MISSING.details.missing` 显示缺项；`E_INVALID_INPUT` 就地字段错误；`E_EXPORT_IO`/`E_IMPORT_*` 显示中文消息与 warnings 列表。

## 实施要点

- 初始化：`settings:get` 返回文本 baseUrl/model、图像 model、key 的 configured/hint/warning、secretStorage；输入框只填 baseUrl/model，不填 key。IPC 调用经 11 的 `call()` 解包。
- 保存按钮：
  - 组装 `SettingsPatch`：文本 baseUrl/model；key 仅在用户输入/清除时带；
  - `settings:update` 返回最新视图，更新提示与警告；
  - 成功后显示「已保存」短提示；不弹大片 toast。
- 文本测试：
  - 草稿值合并已保存值；缺项由后端 `E_CONFIG_MISSING` 返回，前端展示；
  - 成功显示 `ok` 与 `latencyMs`；失败显示 `message`；按钮 loading 防重复。
- 图片测试：
  - 首次点击只打开确认层；确认后调用；取消关闭；
  - 测试可能耗时（提交+轮询），显示 spinner；失败显示脱敏消息；
  - 不显示图片、不下载。
- 导出：
  - 点击调用 `library:export`；main 弹保存框；
  - `cancelled` 不显示错误；
  - `done` 显示 `storyCount`、`illustrationCount`、`filePath`（用户选择路径可展示）。
- 导入：
  - 点击调用 `library:import`；main 弹打开框；
  - `cancelled` 不显示错误；
  - `done` 显示 imported/skipped/failed；warnings 列表可展开；有 imported 时调用 `onLibraryChanged`。
- 密钥警告：
  - `secretStorage==='unavailable'`：常驻黄色警告；
  - `key.warning==='unreadable'`：常驻警告 + 提示重新输入；
  - 两者可同时出现。
- 表单无障碍：label 关联、错误 `aria-describedby`；E2E 选择器稳定。

## 验收标准

- [ ] 两节字段齐全；图像模型只读显示 `wan2.7-image`；无 Base URL/模型可编辑。
- [ ] 已配置密钥显示尾号提示，不回显明文/密文；输入新值整体覆盖；清除按钮写 `null`；空输入不覆盖。
- [ ] 保存按钮显式提交文本/图像配置；阅读器偏好不依赖本页保存。
- [ ] 文本测试用当前草稿值；缺项显示缺哪项；成功显示延迟；失败显示中文消息；不写库。
- [ ] 图片测试先出现花费确认；取消不发请求；确认后 `acknowledgeCost:true`；只生成 1 张，不下载、不落盘；失败显示脱敏消息。
- [ ] `secretStorage=unavailable` 与 `key.warning='unreadable'` 分别显示常驻警告；文案符合 spec。
- [ ] 导出：`cancelled` 不当错误；`done` 显示故事数/插图数/路径；失败显示 `E_EXPORT_IO`。
- [ ] 导入：`cancelled` 不当错误；`done` 显示 imported/skipped/failed/warnings；导入成功后书架刷新；失败显示对应错误。
- [ ] 表单校验：非 http/https、空模型、空密钥（非清除）就地提示，不发请求。
- [ ] 页面不显示堆栈、密钥、内部绝对路径；导出路径为用户选择路径。
- [ ] 880×600 下可用；按钮 loading 防重复提交。

## 测试映射

- spec 覆盖 §7.5、覆盖 F 的 UI 部分、覆盖 E 的导入导出反馈；E2E 路径 7/9 在 31/32。

## 工件引用

- [spec.md](../spec.md) §7.5、§5.1–5.2
- [04 界面原型](../prototypes/04-ui-ia/index.html)
- [ADR-0002](../../../docs/adr/0002-api-keys-encrypted-write-only.md)

## 风险

- 密钥输入框的状态容易误把已配置当成空；必须区分「未改动」「新值」「清除」三态。
- 图片测试是真实花费；前端确认层是最后一道闸门，不能默认勾选或回车直发。
- 导入 warnings 可能很长；列表可滚动，不要把整包路径塞进警告。
- 设置页保存与阅读器即时保存共享 SettingsStore；避免互相覆盖：`SettingsPatch` 只提交本页字段。

## Comments

- Date: 2026-12-03
- Merge: `b70314a`
- 验证：设置冒烟（两节字段、图像模型只读、ftp/空模型就地报错、保存后仅尾号、清除、花费确认取消零请求、880×600）+ 34 条纯函数测试；E2E 路径 7/9 复核。
- 说明：`smoke:settings` 脚本由 code-review 补齐（`faf9429`）；两条常驻密钥警告由纯函数测试覆盖（运行环境无法自然触发不可用状态）。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
