# 18 插图文件存储与启动清扫

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11、17
Spec: [spec.md](../spec.md) §2.3、§2.5
Phase: P2 适配器

## 目标

实现插图文件的临时/成品目录、原子移动、回滚删除，以及启动清扫（tmp + 孤儿插图目录）。生成管线只通过本票的端口写入文件，不直接碰 `fs`。

## 范围

**做**

- `src/main/storage/illustration-store.ts`，实现 11 号契约的 `IllustrationStore`：
  - 路径：
    - 成品：`<userData>/illustrations/<storyId>/<fileName>`；
    - 生成中：`<userData>/tmp/generations/<generationId>/<sceneIndex>.<ext>`。
  - `saveTemp(generationId, sceneIndex, bytes, ext): Promise<TempIllustration>`；
  - `promote(storyId, tempFiles): Promise<PromotedIllustration[]>`：把可用临时图移到最终目录；同名冲突策略为覆盖前先确认目录为空（成品新故事），失败回滚已移动文件；
  - `deleteFinal(storyId)`：删除整个故事插图目录（DB 写入失败回滚用）；
  - `deleteGeneration(generationId)`：删除某会话临时目录；
  - `sweep({ repo, logger })`：清空 `tmp/generations/`；删除没有对应故事行的孤儿插图目录；有故事行的目录保留；
  - `resolveFinalPath(storyId, fileName)`：仅供 main 内部与 25 号协议使用，不暴露给渲染层。
- 文件名只允许相对名（`0.png` 等），拒绝空、绝对路径、`..`、路径分隔符。
- 扩展名来自图像客户端 MIME 映射；本票只接受 `png` / `jpg` / `webp`（或带点形式），未知拒绝。
- 清扫失败只记日志，不抛出、不阻塞启动；单个目录失败继续扫下一个。
- 测试：临时目录、移动、回滚、删除、清扫、孤儿保留、路径拒绝、失败日志。

**不做**

- 不做图像下载/MIME 判断（20 号票）。
- 不做 DB 写入（17/23 号票）；本票只提供文件操作。
- 不在本票调用清扫（26 号票在窗口显示后调度）。
- 不向渲染进程暴露绝对路径（25 号协议负责 URL）。

## 本票决定（推荐方案）

1. **移动用 `fs.rename`，失败回退 copy+unlink**：同一 userData 下通常原子；跨设备/权限异常时回退。仍失败则抛 `E_INTERNAL` 并记日志，由 23 转成插图阶段失败；不要复用导出错误码。
2. **成品目录以故事为单位**：`illustrations/<storyId>/`；`promote` 前确认目录不存在或为空，避免把旧故事文件混入。
3. **清扫是后台尽力而为**：失败只记日志；启动不被清扫失败阻塞（spec §2.3/2.5）。
4. **路径校验在 store 内做**：协议层（25）仍要独立校验，双重防线；store 不信任调用方。
5. **临时文件名用 `sceneIndex.ext`**：与 spec §2.3 一致；不把描述或标题放进路径。

## 实施要点

- `saveTemp` 创建目录 `mkdir -p`；写入后返回 `{ generationId, sceneIndex, fileName, tempPath }`。
- `promote` 接收本次要保存的 ready 场景列表；按 `scene_index` 升序移动；若移动第 N 个失败，删除已移动的第 1..N-1 个文件与该故事目录，保持不留半成品。
- `deleteFinal` 递归删除；不存在视为成功（幂等）。
- `sweep`：
  - 先 `readdir(tmp/generations)`，逐个 `rm -rf`；不存在视为成功；
  - 再 `readdir(illustrations)`，对每个目录名调用 `repo.exists(storyId)`；不存在则删除；
  - 目录名不是合法 storyId 形状时也视为孤儿删除（但不得删除 `illustrations` 根）；
  - 记录 `sweptTemp`、`sweptOrphans`、`errors` 数量。
- 测试用临时根目录注入，不碰真实 `userData`；端口构造注入 `rootDir` 与 `repo`。
- 文件权限默认；不压缩、不转码。

## 验收标准

- [ ] `saveTemp` 在 `<tmp>/generations/<gid>/<scene>.<ext>` 写入原始字节；重复场景覆盖或拒绝（实现需明确并测试）。
- [ ] `promote` 把文件移到 `<illustrations>/<storyId>/`；返回文件名与相对路径；文件字节不变。
- [ ] `promote` 中途失败时，已移动文件被删除，目标故事目录不残留半成品。
- [ ] `deleteFinal` / `deleteGeneration` 幂等；不存在不抛错。
- [ ] `sweep` 清空 `tmp/generations/`；删除无故事行的插图目录；有故事行的目录保留。
- [ ] 清扫失败只写日志，继续处理其他目录，不阻塞调用方。
- [ ] 拒绝绝对路径、`..`、路径分隔符、空文件名、未知扩展名；拒绝时不写文件。
- [ ] 不向渲染层返回绝对路径；`resolveFinalPath` 只在 main 内部导出。
- [ ] 测试全部使用临时目录；结束后清理。

## 测试映射

- spec 覆盖 D 的启动清扫部分：tmp 清理、孤儿删除、有故事行保留、失败只记日志。
- spec §2.3 文件布局与成品写入顺序（文件部分；DB 顺序在 23）。

## 工件引用

- [spec.md](../spec.md) §2.3
- [ADR-0001](../../../docs/adr/0001-persist-only-finished-stories.md)（临时文件与失败会话清理）

## 风险

- 跨设备 `rename` 可能失败；必须有 copy+unlink 回退。
- 清扫误删：只按「无故事行」判定；不能按「空目录」或「旧时间」判定。
- 并发清扫与生成：清扫在启动后后台执行，此时不应有生成会话；仍要避免删除当前会话临时目录，可通过仅清扫启动时已存在的目录或加锁实现，测试写明。
- 文件名来自图像客户端，必须在 store 再校验一次。

## Comments

- Date: 2026-12-03
- Merge: `f49cef0`
- 验证：临时/成品移动、回滚、跨设备 copy+unlink 回退、幂等删除、启动清扫（tmp/孤儿/有故事行保留/失败继续）、路径拒绝；21 用例。
- 说明：按契约对象式签名（`saveTemp(input)`、`sweep({repository,logger})`）；`promote` 返回相对 rootDir 路径；sweep 按启动快照避免误删并发会话目录。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
