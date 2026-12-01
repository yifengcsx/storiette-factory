# 03 百炼图像生成 API 调研 — Findings

日期：2026-12-01
对应票：`.scratch/storiette-mvp/issues/03-bailian-image-api.md`
调研方式：官方文档调研（help.aliyun.com Model Studio），**未调用任何 API**。

## 1. 可用模型与能力

文档口径（2026-11-18 更新）把文生图分为万相（Wan）、千问（Qwen-Image）、Z-Image 三系列。关键对照（价格为华北2·北京，元/张）：

| 模型 | 定位 | 尺寸 | 反向提示词 | 参考图 | 免费额度 | 限流 |
|---|---|---|---|---|---|---|
| wan2.7-image-pro | 旗舰，4K、组图 | 1K/2K/4K 或 768²–4096²，1:8–8:1 | **不支持** | 0–9 张 | 50 张 | 5 RPS / 5 并发 |
| wan2.7-image | 同能力、更快 | 1K/2K 或 768²–2048²，1:8–8:1 | **不支持** | 0–9 张 | 50 张 | 5 RPS / 5 并发 |
| wan2.6-t2i | 画面质感、长文本 | 总像素 1280²–1440²，1:4–4:1 | 支持（≤500 字） | 无 | 无 | 1 RPS / 5 并发 |
| wan2.5-t2i-preview | 上代 | 同上 | 支持 | 无 | 无 | 5 RPS / 5 并发 |
| qwen-image-3.0 / -pro | 文本渲染、可自由设尺寸 | 512²–2048²，1:8–8:1 | **仅 3.0 系列支持** | 支持 | 各 10 张 | 20 RPM / 异步 10 并发 |
| qwen-image-2.1-pro / -turbo | 统一生成+编辑，10 张参考图、RGBA | 同上 | **不支持** | ≤10 张 | 各 10 张 | 20 / 120 RPM |
| z-image-turbo | 速度与性价比 | 见 API 文档 | 不支持 | 无 | 100 张 | 2 RPS，同步不限并发 |
| wanx-v1（旧） | 预设风格枚举（含**水彩**）、ref_mode 风格参考 | 1024²/768×1152/1280×720/720×1280 | 支持 | 支持（refonly/repaint） | 无 | 2 RPS / 2 并发 |

价格来源为计费页与各模型页。**中文提示词全系列原生支持**；正向长度上限：wan2.7 5000 字、wan2.6 2100 字、wan2.5 2000 字。seed 全系支持 `[0,2147483647]`，但官方明确"即使相同 seed 也不保证结果完全一致"。

## 2. API 形态

存在三代协议，**必须按模型选协议**：

- **wan2.7 / wan2.6**：支持**同步** `POST /api/v1/services/aigc/multimodal-generation/generation`（官方"推荐大多数场景"）；也支持异步 `POST /api/v1/services/aigc/image-generation/generation` + `X-DashScope-Async: enable`，再 `GET /api/v1/tasks/{task_id}`。
- **wan2.5 及以下**：**仅异步**，`POST /api/v1/services/aigc/text2image/image-synthesis`，缺 `X-DashScope-Async` 头会报 "current user api does not support synchronous calls"。
- **qwen-image**：DashScope 同步/异步，另有 OpenAI 兼容 `POST /compatible-mode/v1/images/generations`（同步、非流式）。

鉴权统一 `Authorization: Bearer sk-xxx`。域名可用旧的 `https://dashscope.aliyuncs.com/api/v1`（跨业务空间 Key 可用），或推荐迁移到 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1` 以获得更高吞吐。**各地域 Key 独立、不可混用**。

轮询建议：前 30 秒每 3 秒一次、之后拉长，总超时 2 分钟（使用指南）；V2 文档给约 10 秒一次。查询接口默认 20 QPS，**task_id 与图片 URL 均只保留 24 小时**。限流按**主账号**合并计算，超限返回 429，通常 1 分钟内恢复；万相另受"同时处理中任务数"约束（5 个）。EventBridge 回调需公网 URL，桌面端不适用。

## 3. 风格一致性策略

官方可复用骨架："**主体+场景+风格+镜头语言+氛围词+细节修饰**"，风格词典含"水彩：浅水彩，明亮的白色背景，更少细节，梦幻"范例。建议把风格段做成常量字符串（纸张纹理、湿画法晕染、低饱和暖色、留白、无文字），只替换主体与场景，角色外观写成固定短语。

四条增强路径，各有硬限制：

1. **参考图（最有效）**：wan2.7 支持 0–9 张输入图，"主体一致性"是官方卖点；qwen-image-2.1 最多 10 张并"保留人物身份特征"。但 wan2.7 文档明确：**有图片输入时输出宽高比跟随输入图（多图取最后一张）** — 想锁 4:3 须先产出 4:3"风格锚图"再作参考（推断，非明文）。
2. **组图生成**：`enable_sequential=true`、`n` 1–12，官方定义"一次性生成多张有故事连贯性的图像"，仅 wan2.7 两型支持。但"实际数量由模型决定且不超过 n"，**不能保证返回 2–4 张**；该模式下 `thinking_mode`、`color_palette` 不可用。
3. **预设风格枚举**：wanx-v1 的 `style` 含"水彩"，并有 `ref_mode:"refonly"` + `ref_strength:0.7` 的风格参考。风格锁定最硬，但模型老旧、尺寸受限、无免费额度。
4. **seed 复用**：只能"相对稳定"，不可复现，不能作为一致性主手段。

诚实结论：跨故事一致性没有官方"风格 LoRA/风格 ID"机制，只能靠"固定提示词模板 + 风格锚图 + 固定参数"，仍会有可见漂移；角色一致性弱于场景风格一致性。

## 4. 成本

按"成功张数"计费，**失败不计费也不扣免费额度**。单故事 2–4 张：

- wan2.7-image：0.4 / 0.6 / 0.8 元（推荐档）
- wan2.6-t2i、wan2.5-t2i-preview：同价 0.2/张，但能力更弱
- qwen-image-3.0：0.36–0.72 元；2.1-turbo、z-image-turbo：0.2–0.4 元
- wan2.7-image-pro：1.0–2.0 元；qwen-image-2.1-pro：0.5–1.0 元

考虑 30% 重试余量，量产约 **0.8 元/故事**（wan2.7-image）。免费额度仅北京地域、90 天有效：wan2.7 两型各 50 张、qwen-image-2.1/3.0 各 10 张、z-image-turbo 100 张；wan2.5/2.6 文生图**无**免费额度。注意 `n` 默认值陷阱：wan2.5/2.6 的 `n` **默认 4**，不写就是 4 倍花费。

## 5. 失败模式与降级

- `DataInspectionFailed`：输入或输出含敏感内容，改提示词重试。
- `IPInfringementSuspect`：提示词/图片涉嫌侵权；官方路径——先把 `prompt_extend` 设为 `false` 重试，仍报错则必须改词。
- 429（`Throttling.*`）：指数退避，遵守 5 并发；被拒请求不计费。
- `InvalidParameter`：尺寸越界或 `n` 超范围，按模型页约束校验后再发。
- 超时：**提交超时先查 task 状态再决定是否重发**，避免重复计费。
- 输出 URL 24 小时失效：拿到即下载落盘。

建议：单张 2 次重试 + 风格降级（换 qwen-image-3.0 或降低分辨率）→ 仍失败则用占位图并标记待重生成；不要在 429 时换模型硬刷。

## 6. 推荐默认

- **模型**：`wan2.7-image`（0.2 元/张，2K，支持 0–9 张参考图，5 并发，50 张免费额度，同价优于 wan2.6-t2i）。
- **模式**：异步提交 + 轮询（桌面端不阻塞、可断点续查），单张调用而非组图（保证张数确定）。
- **比例**：**4:3 横版**（绘本跨页），`size: "2048*1536"`（3.15M 像素，落在 [768²,2048²] 且 4:3 内）。
- **参数模板**：`{"model":"wan2.7-image","input":{"messages":[{"role":"user","content":[{"text": PROMPT}]}]},"parameters":{"size":"2048*1536","n":1,"seed":SEED,"watermark":false,"thinking_mode":false}}`；PROMPT = `儿童绘本水彩插画，水彩纸纹理与湿画法晕染，{角色固定描述}，{动作}，{场景}，中景，柔和自然光，低饱和暖色调，大量留白，画面干净，无文字，无水印`。
- **反向提示词**：wan2.7 不支持，按官方建议改写为正向"不要出现…"句式；若必须用负向词，改用 `qwen-image-3.0`（0.18 元，支持 `negative_prompt`）。

**只有真机调用才能确认**：同步调用 p50/p95 时延与是否 30s 超时；`2048*1536` 与组图模式是否被接受；水彩模板的实际命中率与跨图漂移；儿童角色提示词是否触发审核；Key 属北京还是新加坡（价格与免费额度不同）。

**置信度**：价格、端点、参数、限流为高（多页交叉一致）；风格一致性效果为中（仅文档与示例，无实测）；时延与审核边界为低。

**遗留问题**：组图是否严格返回 n 张；参考图强制 4:3 是否对非 pro 同样成立；是否需要业务空间专属域名才能满足并发；文档价格随时可能调整，以控制台为准。

## Sources

1. [文本生成图像（使用指南）](https://help.aliyun.com/zh/model-studio/text-to-image)（2026-11-18）
2. [模型列表·图像生成](https://help.aliyun.com/zh/model-studio/model-list-image-generation)（2026-11-18）
3. [万相-文生图V2 API 参考](https://help.aliyun.com/zh/model-studio/text-to-image-v2-api-reference)（2026-11-18）
4. [万相-图像生成与编辑 2.7 API 参考](https://help.aliyun.com/zh/model-studio/wan-image-generation-and-editing-api-reference)（2026-11-18）
5. [千问-图像生成与编辑 API 参考](https://help.aliyun.com/zh/model-studio/qwen-image-generation-and-editing-api-reference)（2026-11-20）
6. [模型调用计费](https://help.aliyun.com/zh/model-studio/model-pricing)（2026-11-30）
7. [限流](https://help.aliyun.com/zh/model-studio/rate-limit)（2026-11-30）
8. [新人免费额度](https://help.aliyun.com/zh/model-studio/new-free-quota)（2026-11-30）
9. [错误码](https://help.aliyun.com/zh/model-studio/error-code)（2026-11-27）
10. [文生图 Prompt 指南](https://help.aliyun.com/zh/model-studio/text-to-image-prompt)（2026-10-10）
11. [Base URL 总览](https://help.aliyun.com/zh/model-studio/base-url)
12. [wan2.6-t2i 模型页](https://help.aliyun.com/zh/model-studio/wan2-6-t2i)（2026-10-10）
13. [wan2.5-t2i-preview 模型页](https://help.aliyun.com/zh/model-studio/wan2-5-t2i)（2026-10-10）
14. [qwen-image-2.1-pro 模型页](https://help.aliyun.com/zh/model-studio/qwen-image-2-1-pro)（2026-10-10）
15. [wan2.7-image 模型页](https://help.aliyun.com/zh/model-studio/wan2-7-image)
16. [万相-文生图 V1 API 参考（wanx-v1）](https://help.aliyun.com/zh/model-studio/text-to-image-api-reference)
17. [异步任务回调](https://help.aliyun.com/zh/model-studio/async-task-api)