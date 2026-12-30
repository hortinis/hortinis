import { defineConfig, devices } from '@playwright/test';

const port = process.env['HORTINIS_E2E_PORT'] ?? 4200;

/**
 * Not `localhost` or `127.0.0.1`: there, Angular's service worker answers no request until it has
 * cached the whole app shell, so a click soon after a first visit waits for seconds. On any other
 * host, as in production, it caches the shell later. Chromium resolves `*.localhost` to this
 * machine and allows service workers on it.
 */
const baseURL = `http://hortinis.localhost:${port}`;

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  fullyParallel: true,
  workers: 6,
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Chromium tries `::1` first, where a development server may use the same port.
        launchOptions: { args: ['--host-resolver-rules=MAP hortinis.localhost 127.0.0.1'] },
      },
    },
  ],
  webServer: {
    command: 'pnpm build && node e2e/production-server.mjs',
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    // Without it, a failed build says only that the server did not start.
    stdout: 'pipe',
  },
});
