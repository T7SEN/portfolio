// The production build the browser tests run against (pnpm build:e2e).
//
// A NEXT_PUBLIC value is written into the client code when the site is
// built. A build with no environment therefore has no site key, and the
// contact form shows its "not set up" line where its fields would be. This
// script runs the build script itself, unchanged, with three public test
// values set for that one child process: E2E_BUILD_ENV in env-lib.mjs. The
// env guard, the build's first step, passes them outside Production and
// refuses them in it, so this can never make a Production build.
//
// --check: builds nothing. Exits 1 unless the build in .next was made with
// those values, so the tests never run against a build made without them.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chunkFiles } from "./budget-lib.mjs";
import { E2E_BUILD_ENV, e2eValuesMissing } from "./env-lib.mjs";

const CHUNKS_DIR = join(".next", "static", "chunks");

if (process.argv.includes("--check")) {
  if (!existsSync(join(".next", "BUILD_ID")) || !existsSync(CHUNKS_DIR)) {
    console.error(
      "FAIL e2e build: no production build in .next; run pnpm build:e2e",
    );
    process.exit(1);
  }
  const missing = e2eValuesMissing(
    chunkFiles(CHUNKS_DIR).map((file) => readFileSync(file, "utf8")),
  );
  if (missing.length > 0) {
    console.error(
      `FAIL e2e build: the build in .next was made without the test value of ${missing.join(" and ")}; run pnpm build:e2e`,
    );
    process.exit(1);
  }
  console.log("ok e2e build");
  process.exit(0);
}

Object.keys(E2E_BUILD_ENV).forEach((name) => console.log(`e2e build: ${name}`));
const build = spawnSync("pnpm run build", {
  shell: true,
  stdio: "inherit",
  env: { ...process.env, ...E2E_BUILD_ENV },
});
if (build.error) console.error(`FAIL e2e build: ${build.error.message}`);
process.exit(build.status ?? 1);
