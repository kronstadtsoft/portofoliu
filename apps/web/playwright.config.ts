import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'
import { E2E_PORT, SESSION_STATE_PATH } from './e2e/support/paths'

const CI = process.env['CI'] !== undefined && process.env['CI'] !== ''

const BASE_URL = `http://localhost:${E2E_PORT}`

const MINUTE = 60_000

export default defineConfig({
  testDir: './e2e',
  // Keep one worker: the single `next dev` CMS is the bottleneck, and a second worker adds heavy RAM pressure.
  workers: 1,
  fullyParallel: false,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  timeout: MINUTE,
  expect: { timeout: 15_000 },
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  globalSetup: './e2e/support/global-setup.ts',
  use: {
    baseURL: BASE_URL,
    storageState: SESSION_STATE_PATH,
    trace: 'on-first-retry',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `./node_modules/.bin/vite dev --port ${E2E_PORT}`,
    url: `${BASE_URL}/login`,
    reuseExistingServer: !CI,
    timeout: 2 * MINUTE,
    stdout: 'pipe',
    stderr: 'pipe',
  },
})
