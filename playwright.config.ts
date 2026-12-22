import { defineConfig, devices } from '@playwright/test'

const executablePath = process.env.CHROMIUM_PATH
const SPEED_SERVER = 'http://localhost:4199'
// A separate folder and port let the tests run next to `just dev`.
const BUILD = '--outDir node_modules/.e2e-dist'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4198',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
  webServer: [
    { command: 'node e2e/speed-server.mjs', url: `${SPEED_SERVER}/__down?bytes=0` },
    {
      command: `pnpm build ${BUILD} && pnpm preview ${BUILD} --port 4198 --strictPort`,
      url: 'http://localhost:4198',
      env: { VITE_SPEED_TARGET: SPEED_SERVER },
    },
  ],
})
