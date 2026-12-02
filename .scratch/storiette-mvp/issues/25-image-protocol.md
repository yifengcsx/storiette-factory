# 25 自定义图片协议与路径边界

Status: resolved
Type: task
Feature: storiette-mvp
Blocked by: 11、18
Spec: [spec.md](../spec.md) §5.3、§6.4
Phase: P2 适配器

## 目标

注册并实现 `storiette-image://<storyId>/<fileName>`，让渲染进程只通过受控 URL 访问插图，杜绝任意文件读取与路径穿越。

## 范围

**做**

- `src/main/security/image-protocol.ts`：
  - 在 `app.ready` 前 `protocol.registerSchemesAsPrivileged`：`storiette-image`，`{ standard: true, secure: true, supportFetchAPI: true, stream: true }`。
  - `app.ready` 后 `protocol.handle('storiette-image', ...)`。
  - URL 解析：host 为 storyId，pathname 为 `/<fileName>`；只允许单段文件名。
  - 校验 storyId 与 fileName 形状：
    - 非空；
    - 只允许 `[A-Za-z0-9._-]`；storyId 额外允许 `-`；
    - 拒绝 `.`、`..`、包含 `/` 或 `\`、控制字符、URL 编码绕过（`%2e%2e`、`%2f`、`%5c`）。
  - 解析根：`<userData>/illustrations/`；用 `path.resolve` + 前缀校验确保最终路径在根内。
  - 文件不存在、越界、非法 → 返回 404（不泄露绝对路径/存在性细节）。
  - 合法文件：返回原始字节与 MIME（按扩展名 `png/jpg/jpeg/webp`），或 `net.fetch(pathToFileURL)`；不得开放目录列表。
- 与 11 的 CSP 协同：生产 CSP 的 `img-src` 允许 `storiette-image:`；不添加 `file://`。
- 测试：
  - 纯函数：parse/validate 对合法与越界输入；URL 编码绕过。
  - 集成：临时 illustrations 目录，合法 URL 返回 200 与字节；缺失/越界 404；目录请求 404。
- 不向渲染进程暴露绝对路径。

**不做**

- 不生成 URL（core 的 `storyImageUrl` 在 11/23）。
- 不写插图（18）、不下载/保存图片（20）。
- 不实现其他自定义协议。
- 不做鉴权/登录（单用户本地）。

## 本票决定（推荐方案）

1. **`protocol.handle` + `net.fetch(pathToFileURL)`**：Electron 现代 API；保留流式与 MIME；若 45.5.0 行为不符，改用 `Response` + `readFile`，但仍在同一路径校验之后。
2. **双重校验**：协议层校验 URL 形状；18 的 store 校验文件路径；不互相替代。
3. **404 统一**：非法、越界、缺失都用 404；不返回 403/400，避免泄露目录结构。
4. **storyId 不查 DB**：只查路径存在性；DB 校验不是协议职责，避免每次图片请求读库。
5. **文件名单段**：`pathname` 去掉前导 `/` 后必须等于 `basename`；禁止多段。

## 实施要点

- 注册 privileged scheme 必须在 `app.ready` 之前；`protocol.handle` 在 ready 之后；26 号票的装配顺序要配合。
- URL 解析用 `new URL(request.url)`；对 `host` 与 `pathname` 做 `decodeURIComponent` 后再校验，注意双重编码。
- 根路径用 `path.resolve(userData, 'illustrations')`；最终文件路径 `path.resolve(root, storyId, fileName)` 必须 `startsWith(root + path.sep)`。
- 不要使用 `path.join(root, url.pathname)` 直接拼接；先拆段。
- 响应头：`Content-Type` 按扩展名；`Cache-Control: no-store`（插图不变但不缓存，避免内存泄漏与陈旧内容）。
- 日志：只记录 404/200 计数与 storyId，不记录绝对路径；错误不抛到渲染层。
- 测试临时目录注入 `userData` 根；不要用真实用户目录。
- E2E 的封面/阅读器/打印都使用该 URL；31 验证实际加载。

## 验收标准

- [ ] 特权 scheme 在 ready 前注册；`storiette-image://` 在渲染进程可加载图片。
- [ ] 合法 URL 返回 200、正确 MIME、字节与文件一致。
- [ ] 缺失文件返回 404；storyId/文件名非法返回 404；不在错误中泄露绝对路径。
- [ ] `..`、`%2e%2e`、`%2f`、`%5c`、绝对路径、多段路径、控制字符全部 404。
- [ ] 目录请求、空文件名、未知扩展名 404。
- [ ] 解析结果始终在 `<userData>/illustrations/` 内；测试用前缀断言。
- [ ] CSP 允许 `storiette-image:`，不允许 `file://`。
- [ ] 日志不含绝对路径；协议不读 DB、不写文件。
- [ ] 大图（几 MB）可正常返回；不一次性把目录所有文件读入内存。

## 测试映射

- spec 覆盖 I 的协议部分：合法访问、越界 404、不暴露绝对路径；§5.3。
- 31 的 E2E 覆盖封面/阅读器/打印视图实际加载。

## 工件引用

- [spec.md](../spec.md) §5.3、§6.4
- [08 数据模型与 IPC](../issues/08-data-model-ipc.md) D12

## 风险

- Electron 45.5.0 的 `protocol.handle`/`net.fetch` 行为需实测；若不支持，改用 `registerFileProtocol` 但必须保留路径校验。
- URL 编码绕过是主要攻击面；测试要覆盖双重编码。
- 协议不查 DB，导入后新故事图片也能访问；这是预期行为，不要加 DB 依赖。

## Comments

- Date: 2026-12-03
- Merge: `4d53f52`
- 验证：26 类攻击向量（`..`/`%2e%2e`/`%2f`/`%5c`/双重编码/绝对路径/多段/控制字符）、合法字节与 MIME、统一 404、日志无绝对路径；两文件集成测试。
- 说明：privileged scheme 在 ready 前注册、ready 后 handle（26 装配）；standard scheme 会小写化 host，storyId 形态须小写兼容。
- 整体验证（2026-12-03，集成分支 `feat/storiette-mvp`）：`typecheck`、809 单测、`format:check`、`build`、25 条 E2E、5 个冒烟脚本全绿。
