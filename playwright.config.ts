import { defineConfig } from '@playwright/test'

/**
 * Playwright-Electron 配置（31 号票）。
 *
 * E2E 只跑构建产物（`npm run test:e2e` 先 `npm run build`），不起 dev server；
 * 单 worker 串行，避免多个 Electron 实例争用系统资源与调试端口。失败时保留
 * trace 与截图，诊断现场写到 `tmp/e2e-artifacts`（gitignore 已覆盖 tmp/）。
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: /.*\.spec\.ts$/,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'tmp/e2e-artifacts',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
})
