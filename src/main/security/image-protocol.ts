import { protocol } from 'electron'
import { STORY_IMAGE_SCHEME } from '@core/contracts/urls'
import type { Logger } from '@core/logging/logger'
import { loadIllustration } from './image-response'

export interface ImageProtocolOptions {
  /** `<userData>/illustrations`；由装配层（26）在 ready 后计算并注入。 */
  illustrationsRoot: string
  logger?: Logger
}

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const

/**
 * 声明 `storiette-image:` 为 standard/secure scheme（spec §5.3）。
 *
 * **必须在 `app.ready` 之前调用**；装配备注见 26 号票。
 */
export function registerImageSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: STORY_IMAGE_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ])
}

/**
 * 接管 `storiette-image://<storyId>/<fileName>` 请求（必须在 `app.ready` 之后）。
 *
 * 薄接线：解析、越界校验与文件读取都在 `image-response` 内完成；本层只把
 * 结果翻成 `Response`。非法、越界、缺失、目录一律 404，不泄露绝对路径。
 */
export function installImageProtocol(options: ImageProtocolOptions): void {
  protocol.handle(STORY_IMAGE_SCHEME, async (request) => {
    const result = await loadIllustration({
      illustrationsRoot: options.illustrationsRoot,
      requestUrl: request.url,
      logger: options.logger,
    })
    if (result.status !== 200) {
      return new Response(null, { status: 404, headers: { ...NO_STORE_HEADERS } })
    }
    return new Response(result.bytes, {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'Content-Length': String(result.bytes.byteLength),
        ...NO_STORE_HEADERS,
      },
    })
  })
}
