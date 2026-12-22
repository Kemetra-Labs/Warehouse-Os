import { defineConfig, devices } from '@playwright/test'
import { EMULATORS } from './tests/e2e/emulatorApi'

export default defineConfig({
  testDir: 'tests/e2e',
  // The tests share one emulator, and some empty it: one at a time there.
  fullyParallel: !EMULATORS,
  ...(EMULATORS ? { workers: 1 } : {}),
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'android-chrome',
      use: {
        ...devices['Pixel 7'],
        launchOptions: {
          args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
        permissions: ['camera'],
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port 5173 --strictPort${EMULATORS ? ' --mode e2e' : ''}`,
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
