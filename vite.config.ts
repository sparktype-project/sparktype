import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { createThemePreviewReloadPlugin } from './src/dev/themePreviewReloadPlugin';
import { createRemoteImportProxyPlugin } from './src/dev/remoteImportProxyPlugin';

export default defineConfig({
  plugins: [tailwindcss(), createThemePreviewReloadPlugin(), createRemoteImportProxyPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
  // Production builds drop console.log calls (progress traces). warn and error are kept.
  esbuild: {
    pure: ['console.log'],
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2015',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          router: ['react-router-dom'],
          ui: ['lucide-react', '@radix-ui/react-dialog'],
        },
      },
    },
  },
  base: '/',
});
