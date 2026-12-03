# 15 随机惊喜种子与避免清单

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11、13
Spec: [spec.md](../spec.md) §4.7、§4.8
Phase: P1 纯函数

## 目标

实现随机惊喜的创作种子采样，以及「换一篇」所需避免清单的纯投影。采样必须可确定性测试，避免清单必须最多 5 条且字段正确。

## 范围

**做**

- `src/core/seed/`：
  - `pools.ts`：角色池 24、场景池 16、物件池 16（spec §4.7 词表）。
  - `sample-seed.ts`：五簇等权 → 簇内均匀；先剔除最近 5 篇主标签；某簇无候选则跳过；全部无候选回退全体 25 标签均匀；角色/场景/物件各均匀抽 1 个。
  - `avoid-list.ts`：把最近 5 篇 `StorySummary` 投影为 `{ title, one_liner, main_tag, ending_form }[]`，最多 5 条。
  - `types.ts`：`Seed`、`AvoidListEntry`、`RecentStoryForDedup`。
- 采样接口注入随机源（DT10）：

```ts
interface SampleSeedInput {
  recentMainTags: string[]       // 最近 5 篇的主标签，按 created_at DESC
  rng: () => number              // [0, 1)，测试注入确定性序列
}
function sampleSeed(input: SampleSeedInput): Seed
```

- 避免清单接口：

```ts
function buildAvoidList(recent: RecentStoryForDedup[]): AvoidListEntry[]
// recent 已按 created_at DESC 排序；最多取前 5 条
```

- 测试覆盖五簇等权、簇内均匀、剔除、空簇跳过、全部剔除回退、池规模 24/16/16、字段来自对应池。

**不做**

- 不查询数据库；`recentMainTags` / `recent` 由 23 号票从仓库取。
- 不渲染提示词（13 号票）；只产出结构化种子/清单。
- 不校验避免清单合规性（spec §4.8 明确是提示词约束）。
- 不生成插图、不调用 AI。

## 本票决定（推荐方案）

1. **随机源注入**：`rng: () => number`，生产用 `Math.random`；测试用固定序列，避免概率型 flaky（DT10）。
2. **主标签剔除只针对最近 5 篇**：与 spec 一致；角色/场景/物件不额外排除最近使用项。
3. **全部簇空时回退全体 25 标签均匀**：护栏，不报错、不返回空。
4. **避免清单字段固定四项**：标题、一句话梗概、主标签、结局形态；不含正文、插图、诊断。
5. **池常量可替换**：允许按同等规模替换词表（U5），但不得引入经典专名或不适龄内容；替换时同步测试规模断言。

## 实施要点

- 五簇权重：每簇 1/5，即使某簇标签数不同；先选簇，再簇内均匀。
- 剔除最近 5 篇主标签后，若某簇为空则从候选簇集合中移除；不要重新分配其权重到全部标签（除非全部空）。
- 若最近 5 篇不足 5 条，按实际条数剔除；重复主标签去重后再剔除。
- 随机源实现 `pick<T>(items: T[], rng)`：`Math.floor(rng() * items.length)`，注意 `rng()` 返回 1 的防御（clamp 到 `length - 1`）。
- 避免清单按传入顺序取前 5 条；调用方负责 `created_at DESC`；本票不排序。
- 类型 `RecentStoryForDedup` 含 `title`、`one_liner`、`main_tag`、`ending_form`；若未来 StorySummary 不含 `one_liner`，由 23 号票用 StoryRecord 投影，不扩 IPC。
- 池内容与 spec 逐项一致；不用「小狐狸」等已存在角色之外的自造词。

## 验收标准

- [ ] 五簇等权：用统计断言（固定序列或大量样本）验证每簇被选中的边际概率约 1/5，而非按标签总数加权。
- [ ] 簇内均匀：固定簇内标签集合，抽样序列覆盖每个标签。
- [ ] 最近 5 篇主标签被剔除：把某簇唯一标签放入 recent，断言该簇不再被选中。
- [ ] 空簇跳过：某簇标签全被剔除时，不选该簇；其他簇仍按等权。
- [ ] 全部簇空：回退到全体 25 标签均匀，返回非空合法种子。
- [ ] 角色/场景/物件各 1 个，分别来自 24/16/16 池；池长度断言锁定。
- [ ] 种子结构 `{ main_tag, character, scene, object }` 字段名与 spec 一致。
- [ ] 灵感模式不调用采样（由 23 保证）；本票不生成 `seed_json`。
- [ ] 避免清单最多 5 条；字段恰为四项；列表为空时返回 `[]`；不修改输入数组。
- [ ] 池内容不含经典故事专名（用 14 号禁用专名表做否定断言）。

## 测试映射

- spec 覆盖 C 的全部条目。
- §4.7 采样规则、§4.8 避免清单字段。

## 工件引用

- [spec.md](../spec.md) §4.7、§4.8
- [06 提示词设计终稿](../design/06-story-prompt-system.md) §2（标签簇）、§3.3–3.4（换一篇模板）

## 风险

- 「五簇等权」容易被实现成「25 标签等权」；测试必须按簇统计，不能只断言返回标签在 25 库内。
- 随机源若用 `Math.random` 默认值，测试必须显式注入；不允许在测试里 mock 全局随机。
- 池词表是用户可审定项（U5）；替换时只改常量与规模断言，不改采样算法。

## Comments

- Date: 2026-12-03
- Merge: `26f9639`
- 验证：五簇等权 / 簇内均匀 / 剔除 / 空簇跳过 / 全空回退 / 池规模 24·16·16 / 避免清单 ≤5 四字段；17 用例。
- 说明：`AvoidListEntry` 按 spec 采用蛇形字段；与 13 模板所需形状的桥接在 23 编排层；池内容用测试内独立 20 专名 oracle 做否定断言。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
