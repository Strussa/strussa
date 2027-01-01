// The contest, played in a browser against a throwaway local Solana network. Needs the built program and the Solana tools.
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "contest",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  use: { ...devices["Pixel 7"], actionTimeout: 10_000, baseURL: "http://localhost:4174", trace: "retain-on-failure" },
  webServer: {
    command: "npx vite build --outDir dist-contest --emptyOutDir && npx vite preview --outDir dist-contest --port 4174 --strictPort",
    port: 4174, env: { VITE_CONTEST: "on", VITE_RPC_URL: "http://127.0.0.1:8999" },
  },
});
