// Prints "ok NAME" or "missing NAME" for every name in .env.example, checking
// the process environment and every .env file `next build` reads
// (BUILD_ENV_FILES), then one "breach NAME: rule" line for every key in the
// wrong environment. Values are never printed (REQ-SEC-01).
//
// Plain run: the whole report. Missing names only block the phase that needs
// them, so it exits 0 unless --strict is passed; --strict exits 1 on a
// missing name or a breach.
// --guard: key placement only, the first step of the build script. A missing
// name never fails it; a breach exits 1, so a wrong key stops the build.
// --env production: checks as Production, which is otherwise read from
// Vercel's VERCEL_ENV.
import { existsSync, readFileSync } from "node:fs";
import {
  BUILD_ENV_FILES,
  effectiveValues,
  envReport,
  exampleNames,
  firstValues,
  isProductionRun,
  placementBreaches,
} from "./env-lib.mjs";

const args = process.argv.slice(2);
const guard = args.includes("--guard");
const strict = args.includes("--strict");

const names = exampleNames(readFileSync(".env.example", "utf8"));
// Every file the build reads, so a key placed in any of them is checked.
const fileValues = firstValues(
  BUILD_ENV_FILES.filter((file) => existsSync(file)).map((file) =>
    readFileSync(file, "utf8"),
  ),
);

const production = isProductionRun(args, process.env);
const breaches = placementBreaches(
  effectiveValues(names, fileValues, process.env),
  production,
);
const where = production ? "Production" : "outside Production";

if (guard) {
  breaches.forEach((line) => console.log(line));
  console.log(
    breaches.length > 0
      ? `FAIL env guard (${where}): ${breaches.length} key${breaches.length === 1 ? "" : "s"} in the wrong environment`
      : `ok env guard (${where})`,
  );
  process.exit(breaches.length > 0 ? 1 : 0);
}

const lines = envReport(names, new Set(fileValues.keys()), process.env);
lines.forEach((line) => console.log(line));
breaches.forEach((line) => console.log(line));
console.log(
  breaches.length > 0
    ? `key placement (${where}): ${breaches.length} breach${breaches.length === 1 ? "" : "es"}`
    : `key placement (${where}): ok`,
);

if (
  strict &&
  (breaches.length > 0 || lines.some((line) => line.startsWith("missing")))
) {
  process.exit(1);
}
