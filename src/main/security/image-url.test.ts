import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveIllustrationRequest } from './image-url'

const ROOT = join('/tmp', 'storiette-test', 'illustrations')

describe('resolveIllustrationRequest（spec §5.3 合法访问）', () => {
  it('把 storiette-image://<storyId>/<fileName> 解析为插图根内的文件路径与 PNG MIME', () => {
    const result = resolveIllustrationRequest(ROOT, 'storiette-image://story-1/0.png')

    expect(result).toEqual({
      ok: true,
      storyId: 'story-1',
      filePath: join(ROOT, 'story-1', '0.png'),
      contentType: 'image/png',
    })
    if (result.ok) {
      expect(result.filePath.startsWith(ROOT + sep)).toBe(true)
    }
  })

  it.each([
    ['0.jpg', 'image/jpeg'],
    ['0.jpeg', 'image/jpeg'],
    ['0.webp', 'image/webp'],
    ['0.PNG', 'image/png'],
  ])('按扩展名映射 %s 的 MIME 为 %s', (fileName, contentType) => {
    const result = resolveIllustrationRequest(ROOT, `storiette-image://story-1/${fileName}`)

    expect(result).toEqual({
      ok: true,
      storyId: 'story-1',
      filePath: join(ROOT, 'story-1', fileName),
      contentType,
    })
    if (result.ok) {
      expect(result.filePath.startsWith(ROOT + sep)).toBe(true)
    }
  })
})

describe('resolveIllustrationRequest（spec §5.3 越界与非法请求一律拒绝）', () => {
  it.each([
    ['非 storiette-image 协议', 'https://story-1/0.png'],
    ['无法解析的 URL', 'not a url'],
    ['缺失 storyId', 'storiette-image:///0.png'],
    ['storyId 为 ..', 'storiette-image://../0.png'],
    ['storyId 为编码后的 ..', 'storiette-image://%2e%2e/0.png'],
    ['storyId 含编码斜杠', 'storiette-image://story%2f1/0.png'],
    ['storyId 含编码反斜杠', 'storiette-image://story%5c1/0.png'],
    ['storyId 含控制字符', 'storiette-image://story%00/0.png'],
    ['storyId 带 userinfo', 'storiette-image://user:pw@story-1/0.png'],
    ['storyId 带端口', 'storiette-image://story-1:8080/0.png'],
    ['空文件名', 'storiette-image://story-1/'],
    ['缺失文件名', 'storiette-image://story-1'],
    ['文件名 ..', 'storiette-image://story-1/..'],
    ['文件名 ..%2f 越界', 'storiette-image://story-1/..%2f..%2fetc%2fpasswd'],
    ['文件名 %2e%2e', 'storiette-image://story-1/%2e%2e'],
    ['文件名 %2e%2e%2f 编码越界', 'storiette-image://story-1/%2e%2e%2fsecret.png'],
    ['文件名含编码反斜杠', 'storiette-image://story-1/..%5csecret.png'],
    ['双重编码的 ..%2f', 'storiette-image://story-1/%252e%252e%252f0.png'],
    ['多段文件名', 'storiette-image://story-1/a/b.png'],
    ['绝对路径文件名', 'storiette-image://story-1//etc/passwd'],
    ['文件名含 NUL', 'storiette-image://story-1/0%00.png'],
    ['文件名含换行', 'storiette-image://story-1/0.png%0a'],
    ['畸形百分号编码', 'storiette-image://story-1/%zz.png'],
    ['未知扩展名 gif', 'storiette-image://story-1/0.gif'],
    ['无扩展名', 'storiette-image://story-1/0'],
    ['只有扩展名', 'storiette-image://story-1/.png'],
  ])('拒绝 %s', (_label, url) => {
    const result = resolveIllustrationRequest(ROOT, url)

    expect(result.ok).toBe(false)
    expect(JSON.stringify(result)).not.toContain(ROOT)
  })
})
