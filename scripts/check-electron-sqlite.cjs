/**
 * 双 ABI 手动验证脚本（ticket 17 / DT05）。
 *
 * 用法：
 *   npm run rebuild:electron
 *   npx electron scripts/check-electron-sqlite.cjs
 *
 * 在 Electron 主进程里 require('better-sqlite3') 并打开 :memory:，
 * 打印 ABI 与 SQLite 版本；任一步失败以非零码退出。
 * Node 侧的同款冒烟由 `npm test` 覆盖（走 Node ABI）。
 */
const Database = require('better-sqlite3')

try {
  const db = new Database(':memory:')
  const sqliteVersion = db.prepare('select sqlite_version() as v').get().v
  db.close()
  const electronVersion = process.versions.electron ?? 'unknown'
  const abi = process.versions.modules
  console.log(`electron=${electronVersion} abi=${abi} sqlite=${sqliteVersion} load=ok`)
  process.exit(0)
} catch (error) {
  console.error('better-sqlite3 load failed in Electron:', error)
  process.exit(1)
}
