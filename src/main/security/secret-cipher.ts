import type { SecretCipher, SecretReadResult, SecretSettingKey } from '@core/contracts/ports'

/** Electron `safeStorage` 的最小可注入面；纯 Node 测试用替身，生产注入真实实现。 */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plaintext: string): Buffer
  decryptString(encrypted: Buffer): string
}

/** 密文版本前缀（spec §2.4）。读取只认这个前缀，其余一律视为不可读。 */
export const SECRET_CIPHER_PREFIX = 'enc:v1:'

/**
 * `SecretCipher` 的 safeStorage 实现。
 *
 * 硬边界见 ADR-0002：只加密落盘、只写不读；系统加密不可用时密钥只留在
 * 本次会话的内存 Map，绝不回退明文落盘。解密失败（换机器、钥匙串重置、
 * 前缀不符）视为未配置，返回 `warning:'unreadable'`，不抛异常、不删旧值。
 */
export function createSecretCipher(safeStorage: SafeStorageLike): SecretCipher {
  const sessionSecrets = new Map<SecretSettingKey, string>()

  return {
    isAvailable: () => safeStorage.isEncryptionAvailable(),

    encrypt(plaintext) {
      const encrypted = safeStorage.encryptString(plaintext)
      return `${SECRET_CIPHER_PREFIX}${encrypted.toString('base64')}`
    },

    read(settingKey, storedValue): SecretReadResult {
      const remembered = sessionSecrets.get(settingKey)
      if (remembered !== undefined) {
        return configuredResult(remembered)
      }
      if (storedValue === null || !storedValue.startsWith(SECRET_CIPHER_PREFIX)) {
        return storedValue === null ? UNCONFIGURED : UNREADABLE
      }
      if (!safeStorage.isEncryptionAvailable()) {
        return UNREADABLE
      }
      try {
        const encoded = storedValue.slice(SECRET_CIPHER_PREFIX.length)
        const plaintext = safeStorage.decryptString(Buffer.from(encoded, 'base64'))
        return plaintext.length > 0 ? configuredResult(plaintext) : UNCONFIGURED
      } catch {
        return UNREADABLE
      }
    },

    remember(settingKey, plaintext) {
      if (plaintext === null || plaintext.length === 0) {
        sessionSecrets.delete(settingKey)
        return
      }
      sessionSecrets.set(settingKey, plaintext)
    },
  }
}

const UNCONFIGURED: SecretReadResult = { plaintext: null, configured: false, hint: '' }
const UNREADABLE: SecretReadResult = {
  plaintext: null,
  configured: false,
  hint: '',
  warning: 'unreadable',
}

function configuredResult(plaintext: string): SecretReadResult {
  return { plaintext, configured: true, hint: hintOf(plaintext) }
}

/** 尾 4 位提示（如 `…ab12`）；提示本身不构成密钥泄露。 */
function hintOf(plaintext: string): string {
  const tail = Array.from(plaintext).slice(-4).join('')
  return `…${tail}`
}
