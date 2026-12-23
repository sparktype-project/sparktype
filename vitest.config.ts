import path from 'path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/setupTests.ts'],
    // Its imports of `lodash/pick` lack the extension Node needs, so Vite resolves them instead.
    server: { deps: { inline: ['@rjsf/shadcn'] } },
    include: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'src/**/__tests__/**/*.{ts,tsx}',
      'scripts/**/*.test.mjs',
    ],
    // Shared test fixtures live beside the tests but are not test files themselves.
    exclude: [...configDefaults.exclude, 'src/**/__tests__/fakeServiceClient.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts'],
    },
  },
});
