import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative URLs let the same build work under any GitHub Pages repository name.
  base: './',
  plugins: [tailwindcss(), svelte()],
  // Browsers store results per address, so the port has to stay the same between runs.
  server: { port: 4180, strictPort: true },
  // three.js is this large, and only loads when the 3D view opens.
  build: { chunkSizeWarningLimit: 600 },
  test: { include: ['src/**/*.test.ts'] },
})
