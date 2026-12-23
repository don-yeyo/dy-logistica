import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 35000,
  expect: {
    timeout: 8000
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] }
    }
  ],
  webServer: {
    command: 'npx vite --mode test --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      VITE_API_URL: '/api',
      VITE_MOCK_AUTH: 'true',
      VITE_ENABLE_USER_IMPERSONATION: 'true',
      VITE_DEFAULT_MOCK_EMAIL: 'chofer.perez@donyeyo.com.ar',
      VITE_ADMIN_PAGE_SIZE: '15',
      VITE_UNSAVED_REMINDER_SECONDS: '60',
      VITE_API_TIMEOUT_MS: '15000',
      VITE_IMAGE_COMPRESSION_QUALITY: '0.70',
      VITE_IMAGE_MAX_WIDTH: '1920',
      VITE_IMAGE_MAX_HEIGHT: '1920',
      VITE_REMITO_REQUIRE_PHOTO: 'true',
      VITE_REMITO_REQUIRE_SIGNATURE: 'true',
      VITE_REMITO_REQUIRE_DNI: 'true',
      VITE_REMITO_MAX_EVIDENCIAS: '4',
      VITE_ENABLE_VERSION_CHECK: 'false'
    }
  }
});
