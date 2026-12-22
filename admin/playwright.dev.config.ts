import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3013'
export default defineConfig({
  testDir: './tests/dev',
  use: { baseURL, channel: 'chrome' },
  webServer: {
    command: 'npm run dev -- --port 3013',
    url: baseURL, reuseExistingServer: false,
    env: { FLAT_GIRL_ADMIN_FLATSPACE_TARGET: 'mock' },
  },
})
