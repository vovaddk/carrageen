import { defineConfig, devices } from '@playwright/test';

const PAGE = 'http://localhost:5391/carrageen/';
const software = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  timeout: software ? 120_000 : 90_000,
  expect: { timeout: software ? 30_000 : 10_000 },
  forbidOnly: software,
  retries: software ? 1 : 0,
  workers: software ? 2 : 3,
  fullyParallel: true,
  reporter: software ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: PAGE,
    trace: 'retain-on-failure',
    // A server has no graphics card: WebGL runs on the processor there.
    launchOptions: { args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  projects: [
    { name: 'desktop', testIgnore: /phone/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', testMatch: /phone/, use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } },
  ],
  webServer: [
    // The built site, under the same path as on GitHub Pages.
    { command: 'npx vite preview --port 5391 --strictPort', url: PAGE, reuseExistingServer: false },
    // The sources, only for comparing the shader with the TypeScript version.
    { command: 'npx vite --port 5392 --strictPort', url: 'http://localhost:5392/carrageen/e2e/harness/parity.html', reuseExistingServer: false },
  ],
});
