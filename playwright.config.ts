import { defineConfig, devices } from "@playwright/test";

const externalBaseUrl = process.env.E2E_BASE_URL?.trim();
const port = Number(process.env.E2E_PORT || "3000");
const baseURL = externalBaseUrl || `http://127.0.0.1:${port}`;
const serverCmd = process.env.E2E_SERVER_CMD?.trim() || "npm run dev";
const browserChannel = process.env.E2E_BROWSER_CHANNEL?.trim() || undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(browserChannel ? { channel: browserChannel } : {}),
      },
    },
    {
      name: "mobile-chrome",
      use: {
        ...devices["Pixel 7"],
        ...(browserChannel ? { channel: browserChannel } : {}),
      },
    },
  ],
  ...(externalBaseUrl
    ? {}
    : {
        webServer: {
          command: serverCmd,
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      }),
});
