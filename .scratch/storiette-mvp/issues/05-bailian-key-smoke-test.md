# 05 百炼密钥试跑验证

Type: task
Status: resolved
Blocked by: 03

## Question

在票 03 给出推荐模型后，用用户提供的百炼 DashScope API key 做一次最小可用性验证，产出事实供票 07 的设计使用。

需要完成（HITL：密钥由用户届时提供，**不得写入任何文件或提交**）：

1. 调用票 03 推荐的图像模型，按推荐参数生成至少 2 张不同提示词的示例图（儿童绘本水彩风）。
2. 记录：实际可用模型名、请求参数、耗时、返回格式、单张成本、示例图表现（风格达成度）。
3. 若失败：记录错误码与原因，评估备选模型并补测一次。

## 答案要求

记录可用模型名与参数模板、示例图路径、成本实测、遗留风险（如审核误杀风格）。

## Answer

（2026-12-02 真机试跑）`wan2.7-image` 可用，参数 `size:"2048*1536" / n:1 / watermark:false / thinking_mode:false` 全部通过；异步任务 + 3 秒轮询，服务端约 6 秒/张；产物 PNG 2048×1536（约 5.9 MB/张）；**图片 URL 位于 `output.choices[0].message.content[0].image`，非票 03 预期的 `output.results[].url`**；两张水彩绘本示例风格达成度高、跨图一致，无审核误杀；成本按定价估算 0.4 元（账单需控制台核实）；示例图路径 `research/05-bailian-smoke/img-01.png`、`img-02.png`，完整记录见 `research/05-bailian-smoke/report.md`。

遗留未测：参考图、seed 复现、组图、审核误杀边界、Key 区域与免费额度。密钥未写入任何文件、未提交。