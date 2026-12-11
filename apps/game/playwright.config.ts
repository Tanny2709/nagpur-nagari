import { defineConfig, devices } from "@playwright/test";

const PORT = 5174; // not 5173, so a running dev server doesn't get in the way

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Software WebGL in headless Chrome. Fine for "does it run", meaningless for frame times.
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
    },
  ],
  webServer: {
    command: `vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
