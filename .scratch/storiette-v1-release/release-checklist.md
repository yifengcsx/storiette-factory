# 小故事工坊 v1.0.0 发布判定与检查清单

Date: 2026-12-03
Candidate: `feat/storiette-mvp` @ `14acf5d`（代码；`a87cb4d` 仅关票文档）
Verdict: **可发布**。本文件是判定与执行依据；实际发布动作按 §5 在单独执行会话完成。

## 1. 自动化门禁（2026-12-03 在候选提交上实测）

| 门禁 | 命令 | 结果 |
| --- | --- | --- |
| 类型 | `npm run typecheck` | 通过（node + web 两份 tsconfig，Node v24.22.2） |
| 单测 | `npm test` | 66 文件 / 809 用例通过 |
| 格式 | `npm run format:check` | 通过 |
| 构建 | `npm run build`（由 `test:e2e` 触发） | main / preload / renderer 三产物成功 |
| E2E | `npm run test:e2e` | 25 / 25 通过（51.2s） |
| 冒烟 | `node scripts/{assembly,library,studio,reader,settings}-smoke/run.mjs` | 5 / 5 通过 |

## 2. 真实世界门禁

| 门禁 | 结果 | 证据（本地，gitignored） |
| --- | --- | --- |
| 真实端到端冒烟（票 01） | 通过：文本 636ms / 图像 3547ms；约 58s 生成《纸船转了个圈》（494 CJK 字、3×2048×1536）；日志/导出包/投影零密钥泄露；约 0.8 元 | `tmp/release-v1/summary.json`、`tmp/release-v1/evidence/library.zip`、`tmp/release-v1/evidence/main.log` |
| 系统打印 vs 导出 PDF（票 02） | 通过：3=3 页、页尺寸差 ≤0.4pt、页眉页脚/断行/插图/边距一致 | `tmp/release-v1/manual/{system-print,export}.pdf`、`tmp/release-v1/manual/png/combo-p{1,2,3}.png`、`tmp/release-v1/comparison.json` |

## 3. 已接受偏差与遗留风险（写入发布说明）

- 拼音开关实现用 `visibility:hidden` 而非 spec 字面的 `display:none`（票 29；实测后者会改变布局高度，违背零回流目标）。
- 失败/取消/退出不留故事行（只存成品，ADR-0001）。
- 模型自评分可能虚高；原创性检查是禁用专名 + 自报相似度，不是语义比对。
- 跨篇插图风格可能可见漂移；seed 不可复现；参考图不做（U3）。
- 拼音词典与规则非 100% 正确（地/得、轻声、儿化等靠词组级覆盖）。
- 导出 PDF 复制文本会混入拼音（spec §8.3）。
- **系统打印 PDF 的 PingFang SC 灰色小字（品牌、元信息、拼音、页眉页脚、「— 完 —」）无文本层、不可复制；视觉完整（票 02 新登记）。**
- 图片不压缩，库体积随插图线性增长（约 6 MB/张），导出包随之增大。
- 系统打印对话框可被用户改写（纸张/缩放/边距）；只保证默认设置下的一致性。
- 非 macOS 平台未验证；楷体回退会改变断行与页数。
- 种子池按 spec 默认内容（U5 不另审定）。

## 4. 人工/未自动化项

- 已完成：真实图像冒烟（U4）、macOS 系统打印「存储为 PDF」逐页对比。
- 未覆盖：非 macOS 字体回退；实际计费以百炼控制台为准（用户可自行核对）。
- 单实例的窗口焦点仅断言窗口数；「最后一张未决且无 ready 时隐藏跳过」由 28 号纯函数测试覆盖（E2E 状态不可达）。

## 5. 发布执行步骤（唯一路径）

前提：§1/§2 全绿且无红项。执行会话负责代码/提交/tag。

1. 合入 main：
   ```bash
   git checkout main
   git merge --no-ff feat/storiette-mvp -m "chore(release): 合入 v1.0.0 发布基线"
   ```
2. 版本升 `1.0.0`。**只改以下四处**（其余 `0.1.0` 字面量是日志上下文/测试夹具样例，不要顺手改）：
   - `package.json` 的 `version`
   - `src/core/archive/manifest.ts` 的 `APP_VERSION`
   - `src/main/app-info.test.ts` 的用例标题与 `pkg.version` 断言
   - `src/main/archive/zip-library-archive.test.ts` 中 `manifest.app_version` 的断言（约 :222）
3. 复跑 §1 全部自动化门禁；任何红项停止发布并按 §6 处理。
4. 新增 `docs/release-notes-v1.0.0.md`：版本、§1/§2 证据摘要、§3 已知限制与接受偏差、§4 人工/未自动化项；并在 README「已知限制」处链接。
5. 打 annotated tag（仓库无远端，不 push）：
   ```bash
   git tag -a v1.0.0 -m "小故事工坊 v1.0.0"
   ```
6. 记录 tag 指向的 commit 与最终门禁结果。

## 6. 失败处理

- 任一必过门禁红 → 发布阻塞；缺陷修复另开实现会话，不得改期望求绿。
- 修复后产生新候选提交，受影响门禁（含人工/真实门禁）在新提交上重跑，并更新本清单。
- 版本升级本身不改变功能行为，故 §2 人工/真实门禁无需重跑；但若升级期间有任何功能代码改动，§2 同样重跑。

## 7. 执行记录（2026-12-03）

- 合入 main：`471f6b0` `chore(release): 合入 v1.0.0 发布基线`（`--no-ff`）。
- 发布基线提交：`7902524` `chore(release): 升版本至 1.0.0 并撰写发布说明`。
- 门禁复跑（`main` @ `7902524`，Node v24.22.2）：`typecheck` ✓；809 单测（66 文件）✓；`format:check` ✓；`build` ✓；E2E 25/25（47.9s）✓；5 个冒烟 ✓。
- 发布说明：[docs/release-notes-v1.0.0.md](../../docs/release-notes-v1.0.0.md)，已从 README「已知限制」链接。
- tag：annotated `v1.0.0` → `7902524`。
- 未 push（仓库无远端）。

