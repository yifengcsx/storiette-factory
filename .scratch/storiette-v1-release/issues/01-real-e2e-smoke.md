# 01 真实端到端冒烟（真实文本＋真实图像）

Type: task
Status: resolved
Blocked by: 无
Label: wayfinder:task

## Question

在发布候选提交上，用用户真实服务完整生成 1 篇故事，验证真实文本契约、真实 DashScope 图像契约、自动入库、成本与零密钥泄露。需要用户本人提供两把 key 并授权约 0.4–1 元花费。

## 执行要点

- 临时 profile（独立 userData），用户亲手在设置页输入文本 Base URL / 模型 / Key 与百炼 Key；agent 不读取、不记录 key。
- 先执行两个「测试连接」：文本一次；图像一次（确认花费后 768×768 单张，不下载）。
- 再完整生成 1 篇（随机惊喜或指定灵感，6–7 岁），观察四阶段文案与插图槽位，成品自动入库。
- 证据：发布候选 commit、应用版本、各阶段耗时、`stories` / `story_illustrations` 行、插图像素尺寸与文件大小、测试连接延迟、失败/重试次数、实际计费（以百炼控制台为准，用户口述记录）。
- 冒烟后核验：日志、导出包、错误详情中真实 key / `Authorization` / `enc:v1:` 零命中（日志阳性对照）；删除临时 profile。
- 失败即记录失败项与复现，判定「发布阻塞」；修复另开实现会话，不改本图判定标准。

## Answer

- 结论：**通过**。2026-12-03 在集成分支 HEAD `759668a` 的构建产物上完成真实端到端冒烟（临时 profile；密钥由用户本机提供，未入库、未入日志）。
- 测试连接：文本「连接成功（延迟 636 ms）」；图像「连接成功（延迟 3547 ms）」（真实 768×768 单张，不下载）。
- 完整生成：约 58s（创作 ~47s → 插图并行 ~10s → 入库）；成品《纸船转了个圈》，6–7 岁、随机惊喜、主标签「同理心」+ 辅标签「分享 / 善良」、物件式结局、12 段、CJK 494 字、3 张 2048×1536 PNG（6.5 / 6.2 / 5.9 MB），自动入库。观测到阶段「正在创作… → 正在画插图…」；自检阶段在 250ms 轮询间隔内瞬时通过、未捕获文案（四阶段文案由 E2E 锁定）。
- 零泄露：真实两把 key、`Authorization`、`enc:v1:` 在 `logs/main.log`、导出 ZIP（含图片字节）、`list` / `load` 投影中零命中；日志阳性对照含 `app.start`、`story.saved`、`settings.testText` / `settings.testImage`、`story.phase` 等事件。
- 证据（gitignored）：导出包 `tmp/release-v1/evidence/library.zip`（manifest + 3 图，18.6 MB）；摘要 `tmp/release-v1/summary.json`；日志副本 `tmp/release-v1/evidence/main.log`。
- 花费：1 张测试图 + 3 张故事图，按票面约 0.8 元，实际以百炼控制台为准。
- 过程说明：首次自动化脚本在生成成功后因调用错 preload 方法名（`list` 应为 `listStories`）中断；证据从同一 profile 抢救，导出改在第二次启动完成（未再调用 AI、无额外故事花费）；profile 与本地密钥文件已删除。
- 对 02 的输入：打印对比可导入上述导出包到一个临时 profile 使用同一篇故事。
