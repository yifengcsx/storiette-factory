/**
 * 日志与错误文案的二次脱敏（spec §6）。
 *
 * 插图服务（core）与图像客户端（main）原先各有一份实现；收成同一纯函数：
 * 抹掉签名 URL、`sk-` 疑似密钥与 Bearer 凭据，压缩空白并限制长度。
 * 不记录提示词本身，调用方只传错误消息。
 */
export function sanitizeLogMessage(message: string): string {
  return message
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/sk-[A-Za-z0-9_-]+/g, '[key]')
    .replace(/bearer\s+[^\s,;"']+/gi, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}
