import { describe, expect, it } from 'vitest'
import { createSecretCipher, type SafeStorageLike } from './secret-cipher'

const SECRET = 'sk-test-ab12'

/**
 * 可注入的 safeStorage 替身：用可逆的文本封装模拟系统钥匙串，
 * 保证纯 Node 测试不 import electron。
 */
function fakeSafeStorage(options: { available?: boolean } = {}): SafeStorageLike & {
  available: boolean
} {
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

describe('SecretCipher', () => {
  it('密文带 enc:v1: 前缀且不含明文，read 解密回明文并给出尾 4 位提示', () => {
    const cipher = createSecretCipher(fakeSafeStorage())

    const stored = cipher.encrypt(SECRET)

    expect(stored.startsWith('enc:v1:')).toBe(true)
    expect(stored).not.toContain(SECRET)
    expect(cipher.read('text.apiKey', stored)).toEqual({
      plaintext: SECRET,
      configured: true,
      hint: '…ab12',
    })
  })

  it('未存值视为未配置；解密失败或无 enc:v1: 前缀视为不可读且不抛异常、不改写旧值', () => {
    const safeStorage = fakeSafeStorage()
    const cipher = createSecretCipher(safeStorage)

    expect(cipher.read('text.apiKey', null)).toEqual({
      plaintext: null,
      configured: false,
      hint: '',
    })

    const encryptedElsewhere = 'enc:v1:bm90LWEtc2VhbGVkLWJ1ZmZlcg=='
    expect(cipher.read('text.apiKey', encryptedElsewhere)).toEqual({
      plaintext: null,
      configured: false,
      hint: '',
      warning: 'unreadable',
    })
    expect(cipher.read('image.dashscopeApiKey', SECRET)).toEqual({
      plaintext: null,
      configured: false,
      hint: '',
      warning: 'unreadable',
    })
    expect(encryptedElsewhere).toBe('enc:v1:bm90LWEtc2VhbGVkLWJ1ZmZlcg==')
  })

  it('safeStorage 不可用时密钥只存会话内存：本会话可读、区分两个键、旧密文不算可用密钥', () => {
    const safeStorage = fakeSafeStorage({ available: false })
    const cipher = createSecretCipher(safeStorage)
    const legacyCiphertext = 'enc:v1:bm90LWEtc2VhbGVkLWJ1ZmZlcg=='

    expect(cipher.isAvailable()).toBe(false)

    cipher.remember('text.apiKey', SECRET)
    expect(cipher.read('text.apiKey', legacyCiphertext)).toEqual({
      plaintext: SECRET,
      configured: true,
      hint: '…ab12',
    })
    expect(cipher.read('image.dashscopeApiKey', null)).toEqual({
      plaintext: null,
      configured: false,
      hint: '',
    })
    expect(cipher.read('image.dashscopeApiKey', legacyCiphertext)).toEqual({
      plaintext: null,
      configured: false,
      hint: '',
      warning: 'unreadable',
    })

    cipher.remember('text.apiKey', null)
    expect(cipher.read('text.apiKey', legacyCiphertext)).toEqual({
      plaintext: null,
      configured: false,
      hint: '',
      warning: 'unreadable',
    })
  })
})
