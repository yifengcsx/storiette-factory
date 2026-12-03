import { describe, expect, it } from 'vitest'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import {
  createHarness,
  deferred,
  makeStoryRecord,
  rawStoryJson,
  recordEvents,
  waitForTerminal,
  type Harness,
} from './test-support'

/** 仓储删除对不存在的 id 会抛 E_NOT_FOUND；准备删除前先落一行。 */
async function seedExistingStory(harness: Harness, storyId: string): Promise<void> {
  await harness.repository.insertStory(makeStoryRecord({ id: storyId }), [])
  harness.journal.length = 0
}

/**
 * 书架删除（spec §4、11 号票）：先删数据库行，成功后清插图目录；
 * 文件清理失败只记日志；数据库失败时故事与文件都保留。
 */
describe('deleteStory 编排', () => {
  it('先删仓储行，成功后清理插图目录，最后记 story.deleted', async () => {
    const harness = createHarness()
    await seedExistingStory(harness, 'story-a')

    await harness.service.deleteStory({ storyId: 'story-a' })

    expect(harness.repository.deleteCalls).toEqual(['story-a'])
    expect(harness.illustrationStore.deleteFinalCalls).toEqual(['story-a'])
    expect(harness.journal).toEqual(['delete:story-a', 'deleteFinal:story-a'])

    const deleted = harness.logger.entries.filter((entry) => entry.event === 'story.deleted')
    expect(deleted).toHaveLength(1)
    expect(deleted[0]?.level).toBe('info')
    expect(deleted[0]?.context).toEqual({ storyId: 'story-a' })
  })

  it('仓储删除失败时不清文件、不记成功日志，错误原样上抛', async () => {
    const harness = createHarness()
    harness.repository.deleteFailure = serviceError(ERROR_CODES.db, '故事删除失败')

    await expect(harness.service.deleteStory({ storyId: 'story-a' })).rejects.toMatchObject({
      code: 'E_DB',
      message: '故事删除失败',
    })

    expect(harness.repository.deleteCalls).toEqual(['story-a'])
    expect(harness.illustrationStore.deleteFinalCalls).toEqual([])
    expect(harness.logger.entries.some((entry) => entry.event === 'story.deleted')).toBe(false)
  })

  it('删除不存在的故事原样抛 E_NOT_FOUND，不清文件', async () => {
    const harness = createHarness()

    await expect(harness.service.deleteStory({ storyId: 'missing' })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    })
    expect(harness.illustrationStore.deleteFinalCalls).toEqual([])
  })

  it('插图目录清理失败只记 story.delete.cleanup-failed，不向调用方报错', async () => {
    const harness = createHarness()
    await seedExistingStory(harness, 'story-a')
    harness.illustrationStore.deleteFinalFailure = Object.assign(new Error('EACCES'), {
      code: 'EACCES',
    })

    await expect(harness.service.deleteStory({ storyId: 'story-a' })).resolves.toBeUndefined()

    const cleanup = harness.logger.entries.filter(
      (entry) => entry.event === 'story.delete.cleanup-failed',
    )
    expect(cleanup).toHaveLength(1)
    expect(cleanup[0]?.level).toBe('warn')
    expect(cleanup[0]?.context).toEqual({ storyId: 'story-a', reason: 'Error' })
    expect(harness.logger.entries.some((entry) => entry.event === 'story.deleted')).toBe(true)
  })
})

describe('删除与进行中的生成会话互不影响', () => {
  it('删除已存在的旧故事不打断正在进行的生成，新故事照常入库', async () => {
    const gate = deferred<string>()
    const harness = createHarness({
      textResponses: [rawStoryJson(), () => gate.promise],
    })
    const recorder = recordEvents(harness.service)

    const first = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一条红围巾',
    })
    const firstTerminal = await waitForTerminal(recorder, first.generationId)
    expect(firstTerminal.type).toBe('done')

    const second = await harness.service.generate({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '一盏小灯笼',
    })
    expect(await harness.repository.exists(first.generationId)).toBe(true)

    await harness.service.deleteStory({ storyId: first.generationId })
    expect(await harness.repository.exists(first.generationId)).toBe(false)

    gate.resolve(rawStoryJson())
    const secondTerminal = await waitForTerminal(recorder, second.generationId)
    expect(secondTerminal.type).toBe('done')
    expect(await harness.repository.exists(second.generationId)).toBe(true)
  })
})
