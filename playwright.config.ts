import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./tests",
  // Gameplay tests keep Chromium's software renderer at 1×. The HiDPI test
  // overrides this to exercise the full drawing buffer on a phone viewport.
  use: { ...devices["Pixel 7"], deviceScaleFactor: 1, baseURL },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: baseURL,
  },
});
