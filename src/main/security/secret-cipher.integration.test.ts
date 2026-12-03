import { describe, expect, it } from 'vitest'
import type { Clock, ImageClient, SettingsStore, TextClient } from '@core/contracts/ports'
import type { Logger } from '@core/logging/logger'
import { createSettingsService } from '@core/settings/settings-service'
import { createSecretCipher, type SafeStorageLike } from './secret-cipher'

const SECRET = 'sk-test-ab12'

/** 可逆的 safeStorage 替身；纯 Node 测试不 import electron。 */
function fakeSafeStorage(options: { available?: boolean } = {}): SafeStorageLike {
  const state = {
    available: options.available ?? true,
    isEncryptionAvailable: () => state.available,
    encryptString: (plaintext: string): Buffer => Buffer.from(`sealed:${plaintext}`, 'utf8'),
    decryptString: (encrypted: Buffer): string => {
      const text = encrypted.toString('utf8')
      if (!text.startsWith('sealed:')) {
        throw new Error('cannot decrypt')
      }
      return text.slice('sealed:'.length)
    },
  }
  return state
}

interface Harness {
  service: ReturnType<typeof createSettingsService>
  data: Map<string, string>
}

function createHarness(
  cipher: ReturnType<typeof createSecretCipher>,
  data: Map<string, string>,
): Harness {
  const store: SettingsStore = {
    async get(key) {
      return data.get(key) ?? null
    },
    async set(key, value) {
      data.set(key, value)
    },
    async delete(key) {
      data.delete(key)
    },
    async all() {
      return Object.fromEntries(data)
    },
  }
  const notCalled = (): never => {
    throw new Error('本测试不应调用 AI 客户端')
  }
  const textClient: TextClient = { complete: async () => notCalled() }
  const imageClient: ImageClient = {
    generateOne: async () => notCalled(),
    testImage: async () => notCalled(),
  }
  const clock: Clock = { now: () => new Date('2026-12-02T10:00:00.000Z') }
  const logger: Logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} }
  return {
    service: createSettingsService({ store, cipher, textClient, imageClient, clock, logger }),
    data,
  }
}

describe('SecretCipher × SettingsService', () => {
  it('密文以 enc:v1: 落库、明文不进库、视图只留尾号；重启可解密；解密失败视为未配置且保留旧值', async () => {
    const data = new Map<string, string>()
    const { service } = createHarness(createSecretCipher(fakeSafeStorage()), data)

    const view = await service.update({ text: { apiKey: SECRET } })

    const ciphertext = data.get('text.apiKey')
    expect(ciphertext?.startsWith('enc:v1:')).toBe(true)
    expect(ciphertext).not.toContain(SECRET)
    expect([...data.values()].join('\n')).not.toContain(SECRET)
    expect(view.text.key).toEqual({ configured: true, hint: '…ab12' })
    expect(view.secretStorage).toBe('available')

    const restarted = createHarness(createSecretCipher(fakeSafeStorage()), data)
    const reloaded = await restarted.service.get()
    expect(reloaded.text.key).toEqual({ configured: true, hint: '…ab12' })
    expect(reloaded.secretStorage).toBe('available')

    const brokenSafeStorage: SafeStorageLike = {
      isEncryptionAvailable: () => true,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => {
        throw new Error('keychain reset')
      },
    }
    const broken = createHarness(createSecretCipher(brokenSafeStorage), data)
    const brokenView = await broken.service.get()
    expect(brokenView.text.key).toEqual({
      configured: false,
      hint: '',
      warning: 'unreadable',
    })
    expect(data.get('text.apiKey')).toBe(ciphertext)
  })
})
