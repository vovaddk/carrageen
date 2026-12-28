import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/carrageen/',
  build: { target: 'es2023', assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
