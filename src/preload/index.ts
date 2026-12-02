/**
 * preload 白名单桥接在 26 号票实现。
 *
 * 本票刻意留空：不向渲染进程暴露任何通道，避免未经入参校验的 API 提前出现。
 * 26 号票必须严格按 `@core/contracts/ipc` 的 15 个 invoke 方法 + 1 个事件
 * 订阅来装配 `window.storiette`。
 */
export {}
