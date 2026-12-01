# 08 数据模型与 IPC 契约

Type: grilling
Status: open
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