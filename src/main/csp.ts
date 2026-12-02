/**
 * 渲染进程 CSP（spec §6.2、§6.4、S20）。
 *
 * 生产策略默认只允许 `self`；插图通过自定义协议 `storiette-image:` 与
 * `data:` 放行。开发策略只为 Vite HMR 的必要能力放宽（内联脚本与
 * websocket 连接），不关闭 `webSecurity`，也不引入 `unsafe-eval`。
 */
const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: storiette-image:",
  "connect-src 'self'",
].join('; ')

const DEVELOPMENT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: storiette-image:",
  "connect-src 'self' ws: wss: http: https:",
  "font-src 'self' data:",
].join('; ')

export function buildContentSecurityPolicy(options: { dev: boolean }): string {
  return options.dev ? DEVELOPMENT_CSP : PRODUCTION_CSP
}
