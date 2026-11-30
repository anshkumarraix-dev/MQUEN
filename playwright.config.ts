import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ],
  webServer: {
    command: `"${process.execPath}" ./node_modules/vite/bin/vite.js --port 5173 --host 127.0.0.1`,
    url: 'http://127.0.0.1:5173',
    timeout: 60000,
    reuseExistingServer: !process.env.CI
  }
});
