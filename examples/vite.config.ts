import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  root: __dirname,
  base: './',
  resolve: {
    alias: {
      'three-dynamic-sky': resolve(__dirname, '../src/index.ts'),
    },
  },
  build: {
    outDir: resolve(__dirname, '../dist-site/examples'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        minimalSky: resolve(__dirname, 'demos/01-minimal-sky/index.html'),
        atmosphereLut: resolve(__dirname, 'demos/02-atmosphere-lut/index.html'),
        aerialPerspective: resolve(__dirname, 'demos/03-aerial-perspective/index.html'),
      },
    },
  },
})
