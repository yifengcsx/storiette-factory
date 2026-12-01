# 05 百炼密钥试跑 — Findings

日期：2026-12-02
对应票：`.scratch/storiette-mvp/issues/05-bailian-key-smoke-test.md`
方式：**真机调用**（用户提供 DashScope key，仅用于当次请求，未写入任何文件、未提交）。

## 结论摘要

- `wan2.7-image` 实测可用：默认域名 `https://dashscope.aliyuncs.com/api/v1` + 用户 key 直接通过（跨业务空间 key）。
- 异步任务模式：提交 → 轮询；2 个任务均在提交后**约 6 秒**完成（3 秒轮询间隔下总 wall time ≈ 8 秒）。
- 参数 `size:"2048*1536"`、`n:1`、`watermark:false`、`thinking_mode:false` 全部被接受；产物为 **PNG 2048×1536（RGBA）**，单张约 5.9 MB。
- **响应形态与票 03 预期不同**：图片 URL 位于 `output.choices[0].message.content[0].image`，**不是** `output.results[].url`。客户端解析必须按前者。
- 两张图水彩绘本风格达成度高、跨图风格一致；无审核误杀；无文字/水印。
- 成本：按票 03 定价估算 **0.4 元**（2 张 × 0.2）；账单与免费额度抵扣情况**无法从 API 侧核实**。

## 请求契约（实测）

- 提交：`POST https://dashscope.aliyuncs.com/api/v1/services/aigc/image-generation/generation`
  - Headers：`Authorization: Bearer <key>`、`Content-Type: application/json`、`X-DashScope-Async: enable`
  - Body（实测可用）：

    ```json
    {
      "model": "wan2.7-image",
      "input": {"messages": [{"role": "user", "content": [{"text": "<PROMPT>"}]}]},
      "parameters": {"size": "2048*1536", "n": 1, "watermark": false, "thinking_mode": false}
    }
    ```

- 查询：`GET https://dashscope.aliyuncs.com/api/v1/tasks/{task_id}`
- 关键返回字段：
  - `output.task_status`：`PENDING` / `RUNNING` / `SUCCEEDED`
  - `output.choices[0].message.content[0].image`：图片 presigned URL（`Expires` 约 24 小时）
  - `usage`：`{ size, image_count, input_tokens, output_tokens, total_tokens }`（计费按张，tokens 仅记录）

## 实测时间线

| 任务 | 提示词要点 | submit_time | end_time | 服务端耗时 | usage tokens |
|---|---|---|---|---|---|
| 1（img-01） | 红围巾小狐狸、暖黄小灯笼、雪后森林、月光 | 02:38:18.702 | 02:38:24.650 | 5.95 s | 303（in 301 / out 2） |
| 2（img-02） | 小兔子与月亮信使、屋顶交接信件、星空村庄 | 02:38:19.027 | 02:38:24.773 | 5.75 s | 313（in 311 / out 2） |

任务 id：`387630e5-ed5b-4c4b-a59d-890721bce297`（img-01）、`dd9cf161-a3a9-4a34-9bb4-214d74ee9ad2`（img-02）。
提交 request_id：`eca9baca-c267-9f64-830e-f39b34b9bbb8`、`b995d7e7-b7ce-96be-9d3a-684254913575`。

## 提示词与产物

共用风格段（票 03 模板）：`儿童绘本水彩插画，水彩纸纹理与湿画法晕染，{主体…}，{动作/场景…}，中景，柔和自然光，低饱和暖色调，大量留白，画面干净，无文字，无水印`

- **img-01.png**：要素全部命中——红围巾小狐狸、暖黄灯笼、雪后森林与月光树影；水彩纸纹理、湿画晕染、左侧大量留白；无文字水印；适龄友好。
- **img-02.png**：场景/道具/氛围命中——屋顶、信件、星空、村庄剪影；**「月亮信使」被具象为背着邮包的兔子**（抽象称谓被模型自行解释），提示词应写具体外观。
- 跨图一致性：纸纹、线稿+淡彩、低饱和暖色高度一致，支持「固定模板 + 具体场景」的风格策略。

## 成本

- 本次 2 张成功；按定价估算 0.4 元。
- `usage` 只返回 tokens，**账单/免费额度是否抵扣需用户到百炼控制台核实**。
- 单张 2048×1536 PNG ≈ 5.9 MB；本机入库前建议转 JPEG/WebP 压缩（存储规划见票 08）。

## 对票 07（视觉与排版规范）的输入

- 4:3 横版 2048×1536 可直接作为插图规范尺寸。
- 实测服务端生成约 6 s/张；生成编排按异步轮询（3 s 间隔）即可，阅读器无额外等待设计需求。
- 风格模板可固定；角色描述必须具体化（避免「月亮信使」这类抽象称谓）。
- 图片 URL 24 小时失效 → 生成成功后必须立即下载落盘（票 03 结论复证）。

## 遗留风险 / 未测项

- 敏感内容审核边界未触发（本组儿童提示词正常通过）；误杀风险仍在。
- 参考图（风格锚图）路径未测——本次为纯文生图。
- seed 复现性未测（官方亦不保证一致）。
- 组图（`enable_sequential`）未测。
- Key 区域（北京/新加坡）与免费额度归属未辨（默认域名可通）。

## 产物清单

- `img-01.png`、`img-02.png`（2048×1536 PNG，各约 5.9 MB）
- 本报告
- 原始 submit/task JSON 含 24 小时有效的签名图片 URL，已删除不作长期留存；关键字段已摘录本报告。