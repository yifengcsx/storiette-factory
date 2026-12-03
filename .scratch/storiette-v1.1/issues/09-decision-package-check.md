# 09 决策包完整性核对与 /to-spec 交接清单

Type: task
Status: resolved
Blocked by: 02, 03, 04, 05, 06, 07, 08
Label: wayfinder:task

## Question

在 02–08 全部 resolved 后核对决策包是否足以让 /to-spec 一次成稿：

1. 逐项核对六项改进：用户可见行为、数据/契约影响、失败与验收口径、明确不做项是否齐全；缺失则回开票（新建 child 票并接依赖）。
2. 核对地图 `Not yet specified`：清空或转为新票；`Out of scope` 是否仍准确。
3. 产出 `.scratch/storiette-v1.1/handoff-to-spec.md`：每项决策摘要＋票面链接＋已知约束＋建议的测试接缝候选（仅候选，最终由 /to-spec 与用户确认）。
4. 核对六项之间无互相矛盾的决策（尤其 03↔06、08 与既有防重复计费决策）。

## Answer

- 结论：**决策包完整，无缺口需回开票**。六项均覆盖用户可见行为、数据/契约影响、失败与验收口径、明确不做项；跨项无矛盾。
- 核对项：02 删除、03 方向性、04 图标、05＋10 年龄带、06 人类主角、07＋08 进度与成功率；10 的研究证据已归档。
- 地图 `Not yet specified` 已为「暂无」；`Out of scope` 准确；无新票。
- 跨项对齐：IPC 通道 15→17；`PROMPT_VERSION` 由 05/06 合并升一次（建议 2）；`reason` 枚举 07/08 共用；采样优先级 03 `preferredTags` > 05 权重，06 类型只过滤角色。
- 交接清单：[handoff-to-spec.md](../handoff-to-spec.md)。
- 地图收口：`map.md` 置为 `Status: resolved`。下一步：开 /to-spec 会话，读地图＋交接清单＋票面，合成 spec。