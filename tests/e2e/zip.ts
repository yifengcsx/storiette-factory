import { createWriteStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { ZipFile } from 'yazl'
import { open as openZipArchive, type Entry, type ZipFile as ZipReader } from 'yauzl'

/**
 * E2E 的 ZIP 读写工具（32 号票）。
 *
 * 导出包检查、坏包重打包都用 `yauzl`/`yazl`（已有运行时依赖），不依赖系统
 * `unzip` 命令；重打包只改目标条目，其余字节原样保留，避免测试自身损坏包。
 */

export interface ZipEntryData {
  name: string
  bytes: Buffer
}

/** 读取全部非目录条目（按归档顺序）。 */
export async function readZipEntries(filePath: string): Promise<ZipEntryData[]> {
  return new Promise((resolve, reject) => {
    openZipArchive(filePath, { lazyEntries: true }, (openError, archive) => {
      if (openError !== null || !archive) {
        reject(openError ?? new Error('无法打开 ZIP'))
        return
      }
      const entries: ZipEntryData[] = []
      let settled = false
      const fail = (error: unknown): void => {
        if (settled) {
          return
        }
        settled = true
        archive.close()
        reject(error)
      }
      archive.on('error', fail)
      archive.on('end', () => {
        if (settled) {
          return
        }
        settled = true
        archive.close()
        resolve(entries)
      })
      archive.on('entry', (entry: Entry) => {
        if (settled) {
          return
        }
        if (entry.fileName.endsWith('/')) {
          archive.readEntry()
          return
        }
        openEntryStream(archive, entry).then((stream) => {
          const chunks: Buffer[] = []
          stream.on('data', (chunk: Buffer) => chunks.push(chunk))
          stream.on('end', () => {
            entries.push({ name: entry.fileName, bytes: Buffer.concat(chunks) })
            archive.readEntry()
          })
          stream.on('error', fail)
        }, fail)
      })
      archive.readEntry()
    })
  })
}

/** 条目名列表（用于「含 manifest + 全部插图」断言）。 */
export async function listZipEntryNames(filePath: string): Promise<string[]> {
  const entries = await readZipEntries(filePath)
  return entries.map((entry) => entry.name)
}

function openEntryStream(archive: ZipReader, entry: Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    archive.openReadStream(entry, (error, stream) => {
      if (error !== null || !stream) {
        reject(error ?? new Error('无法读取 ZIP 条目'))
        return
      }
      resolve(stream)
    })
  })
}

/** 程序化重打包：`transform` 返回新条目列表（可删条目、改 manifest）。 */
export async function repackZip(
  sourcePath: string,
  targetPath: string,
  transform: (entries: ZipEntryData[]) => ZipEntryData[],
): Promise<void> {
  const source = await readZipEntries(sourcePath)
  const entries = transform(source)
  await writeZipEntries(targetPath, entries)
}

export async function writeZipEntries(filePath: string, entries: ZipEntryData[]): Promise<void> {
  const zip = new ZipFile()
  for (const entry of entries) {
    zip.addBuffer(entry.bytes, entry.name)
  }
  const output = createWriteStream(filePath)
  const written = pipeline(zip.outputStream, output)
  written.catch(() => {})
  zip.end()
  await written
}

/** `manifest.json` 原文；缺失返回 null（保留「坏包」场景的原始字节）。 */
export async function readManifestEntry(entries: ZipEntryData[]): Promise<Buffer | null> {
  return entries.find((entry) => entry.name === 'manifest.json')?.bytes ?? null
}

/**
 * 导出包里的文本条目：`manifest.json` 与任何 JSON/文本文件。
 * 插图是 PNG/JPEG/WebP 二进制，不在此列（另可按字节扫描）。
 */
export function textEntries(entries: ZipEntryData[]): ZipEntryData[] {
  return entries.filter((entry) => /\.(json|txt|md|log)$/i.test(entry.name))
}

/** 条目里是否命中任一子串（UTF-8 文本或二进制都按字节查）。 */
export function entriesContain(entries: ZipEntryData[], needle: string): string[] {
  const target = Buffer.from(needle, 'utf8')
  return entries.filter((entry) => entry.bytes.includes(target)).map((entry) => entry.name)
}

/** 从文件读回 manifest JSON（已解析）；供断言与篡改。 */
export async function readManifestJson(filePath: string): Promise<Record<string, unknown>> {
  const entries = await readZipEntries(filePath)
  const raw = await readManifestEntry(entries)
  if (raw === null) {
    throw new Error('导出包缺少 manifest.json')
  }
  return JSON.parse(raw.toString('utf8')) as Record<string, unknown>
}

/** 便捷包装：读源包、替换 manifest 后写到目标路径。 */
export async function rewriteManifest(
  sourcePath: string,
  targetPath: string,
  mutate: (manifest: Record<string, unknown>) => Record<string, unknown> | null,
): Promise<void> {
  await repackZip(sourcePath, targetPath, (entries) => {
    const rest = entries.filter((entry) => entry.name !== 'manifest.json')
    const current = entries.find((entry) => entry.name === 'manifest.json')
    if (current === undefined) {
      throw new Error('源包缺少 manifest.json')
    }
    const manifest = JSON.parse(current.bytes.toString('utf8')) as Record<string, unknown>
    const next = mutate(manifest)
    if (next === null) {
      return rest
    }
    return [{ name: 'manifest.json', bytes: Buffer.from(JSON.stringify(next, null, 2)) }, ...rest]
  })
}

/** 读取导出包中的 manifest 文本（诊断用）。 */
export async function readFileText(path: string): Promise<string> {
  return readFile(path, 'utf8')
}
