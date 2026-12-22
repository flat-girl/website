import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/dev',
  globalSetup: './tests/require-local-commerce.ts',
  use: {
    baseURL: 'http://127.0.0.1:3000',
    channel: 'chrome',
  },
  webServer: {
    command: 'npm run dev',
    env: { FLAT_GIRL_FLATSPACE_TARGET: 'mock' },
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: !process.env.CI,
  },
})
