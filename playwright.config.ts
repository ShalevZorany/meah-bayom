import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5179',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'on-first-retry',
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
  },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5179 --strictPort',
    url: 'http://127.0.0.1:5179/api/health',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
