// Shared Vite config for every theme. lib/bundle.js passes `root` (the theme
// directory) and `outDir`, so the theme being built decides both.
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    emptyOutDir: true,
    // rollupOptions.input is set per theme in scripts/lib/bundle.js
    rollupOptions: {
      output: {
        assetFileNames: 'styles.css'
      }
    }
  }
})
