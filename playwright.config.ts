import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e', timeout: 120_000, workers: 1, fullyParallel: false, reporter: 'list',
  use: { baseURL: 'http://localhost:4173', serviceWorkers: 'block' },
  webServer: [
    { command: 'pnpm --filter @truthloop/server exec tsx ../../e2e/stack.ts', url: 'http://localhost:3001/health', reuseExistingServer: false },
    { command: 'pnpm --filter @truthloop/web preview --strictPort', url: 'http://localhost:4173', reuseExistingServer: false },
  ],
});
