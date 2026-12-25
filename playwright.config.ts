import { defineConfig, devices } from "@playwright/test";

import { SECRET_NAMES } from "./scripts/budget-lib.mjs";

const PORT = 3100;

// The specs in e2e/gpu and e2e/headed need a headed browser on a real GPU,
// so they run only through playwright.engine.config.ts (the development
// server) and playwright.gpu.config.ts (the production build).
const GPU_SPECS = /[\\/]e2e[\\/](?:gpu|headed)[\\/]/;

// The loader's spec and the tests tagged @timed measure waits that the CPU
// other browsers take can stretch, so they run in projects of their own
// after the rest (D-204).
const TIMED_SPECS = /loader\.spec\.ts/;
const TIMED_TAG = /@timed/;
// In the timed projects: every test of the loader's spec, and the tagged
// tests of the other specs they match.
const TIMED = /REQ-LOAD-01|@timed/;

// Gates run against the e2e build: run `pnpm build:e2e` first. It is the
// production build made with three public test values (scripts/build-e2e.mjs),
// so the form shows its fields and the analytics code runs, against hosts the
// specs answer themselves.
// channel "chromium" is the full browser in new headless mode. Never pass
// --disable-gpu: it turns off WebGL and WebGPU.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Half the cores is Playwright's default, 14 on the 28 of the computer this
  // runs on. Six take the same six minutes over the two main projects, since
  // the browsers share one GPU, and each test runs twice as fast, so a wait
  // has twice the room when something else uses the computer (D-254).
  workers: 6,
  forbidOnly: true,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      testIgnore: [/vitals\.spec\.ts/, TIMED_SPECS, GPU_SPECS],
      grepInvert: TIMED_TAG,
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "phone",
      testIgnore: [/vitals\.spec\.ts/, TIMED_SPECS, GPU_SPECS],
      grepInvert: TIMED_TAG,
      use: {
        ...devices["Pixel 5"],
        channel: "chromium",
        viewport: { width: 375, height: 812 },
      },
    },
    // The timed tests run after the main projects, two at a time each, so
    // their measured waits are not set by the CPU the other browsers take:
    // the loader's minimum, limit and ripple, and the sound starting. Each
    // failed only under the full parallel run and passed ten in ten with two
    // workers (D-204).
    {
      name: "timed-desktop",
      testMatch: [TIMED_SPECS, /interface\.spec\.ts/],
      testIgnore: GPU_SPECS,
      grep: TIMED,
      dependencies: ["desktop", "phone"],
      workers: 2,
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "timed-phone",
      testMatch: [TIMED_SPECS, /interface\.spec\.ts/],
      testIgnore: GPU_SPECS,
      grep: TIMED,
      dependencies: ["desktop", "phone"],
      workers: 2,
      use: {
        ...devices["Pixel 5"],
        channel: "chromium",
        viewport: { width: 375, height: 812 },
      },
    },
    // Lab vitals run after every other project, one test at a time, so no
    // other browser competes for the CPU while they measure (D-019).
    {
      name: "phone-vitals",
      testMatch: /vitals\.spec\.ts/,
      dependencies: ["timed-desktop", "timed-phone"],
      workers: 1,
      use: {
        ...devices["Pixel 5"],
        channel: "chromium",
        viewport: { width: 375, height: 812 },
      },
    },
  ],
  webServer: {
    // The check stops a run against a build made without those values.
    command: `node scripts/build-e2e.mjs --check && pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    // The handler's names are empty for this server whatever .env.local
    // holds, so it answers "not configured" and no spec can send a real
    // message: specs answer POST /api/contact themselves (REQ-FORM-03).
    env: Object.fromEntries(SECRET_NAMES.map((name) => [name, ""])),
  },
});
