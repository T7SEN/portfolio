// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  E2E_BUILD_ENV,
  POSTHOG_HOST_NAME,
  POSTHOG_KEY_NAME,
  POSTHOG_TEST_PLACEHOLDER,
  TURNSTILE_SECRET_NAME,
  TURNSTILE_SITE_KEY_NAME,
  TURNSTILE_TEST_KEYS,
  BUILD_ENV_FILES,
  e2eValuesMissing,
  effectiveValues,
  envReport,
  envValues,
  exampleNames,
  firstValues,
  isProductionRun,
  namesWithValues,
  placementBreaches,
} from "./env-lib.mjs";

// Stand-ins shaped like real keys. Neither is a published test value.
const REAL_SITE_KEY = "0x4AAAAAAAfixtureSiteKey00";
const REAL_SECRET = "0x4AAAAAAAfixtureSecretValue0000000";
const REAL_TOKEN = "phc_fixtureProjectToken000000000000000000000";

const [PASS_SITE_KEY] = TURNSTILE_TEST_KEYS.siteKeys;
const [PASS_SECRET] = TURNSTILE_TEST_KEYS.secrets;

const values = (entries) => new Map(Object.entries(entries));

describe("env check", () => {
  it("REQ-SEC-01 reads names from the example file and skips comments", () => {
    const example =
      "# a comment\nRESEND_API_KEY=\n\nNEXT_PUBLIC_POSTHOG_KEY=\n# OLD_NAME=\n";
    expect(exampleNames(example)).toEqual([
      "RESEND_API_KEY",
      "NEXT_PUBLIC_POSTHOG_KEY",
    ]);
  });

  it("REQ-SEC-01 counts only names with a non-empty value", () => {
    const local =
      'A=1\r\nB=\nC=""\n# D=1\nexport E=x\nF= # note\nG=abc # note\nH="a # b"\nI=#note\n';
    expect([...namesWithValues(local)].sort()).toEqual(["A", "E", "G", "H"]);
    expect(Object.fromEntries(envValues(local))).toEqual({
      A: "1",
      E: "x",
      G: "abc",
      H: "a # b",
    });
  });

  it("REQ-SEC-01 REQ-SEC-03 REQ-PRIV-05 reads the spellings the build reads: a colon after the name, and a comment with no space before it", () => {
    const text = `NEXT_PUBLIC_POSTHOG_KEY: ${REAL_TOKEN}\nTURNSTILE_SECRET_KEY=${PASS_SECRET}#note\nNOT_A_VALUE:x\n`;
    expect(Object.fromEntries(envValues(text))).toEqual({
      NEXT_PUBLIC_POSTHOG_KEY: REAL_TOKEN,
      TURNSTILE_SECRET_KEY: PASS_SECRET,
    });
    // Each is the breach it would be in the build.
    const read = envValues(text);
    expect(placementBreaches(read, false).join("\n")).toContain(
      "NEXT_PUBLIC_POSTHOG_KEY",
    );
    expect(placementBreaches(read, true).join("\n")).toContain(
      "TURNSTILE_SECRET_KEY",
    );
  });

  it("REQ-SEC-01 REQ-SEC-03 a quoted value ends at its own closing quote, whatever a comment after it holds", () => {
    const text = `TURNSTILE_SECRET_KEY="${PASS_SECRET}" # the "test" key\nNEXT_PUBLIC_POSTHOG_KEY='${REAL_TOKEN}' # it's real\nRESEND_API_KEY=\`a\` # \`b\`\n`;
    expect(Object.fromEntries(envValues(text))).toEqual({
      TURNSTILE_SECRET_KEY: PASS_SECRET,
      NEXT_PUBLIC_POSTHOG_KEY: REAL_TOKEN,
      RESEND_API_KEY: "a",
    });
    expect(placementBreaches(envValues(text), true).join("\n")).toContain(
      "TURNSTILE_SECRET_KEY",
    );
  });

  it("REQ-SEC-01 prints ok or missing and never a value", () => {
    const secret = "s3cr3t-value-123";
    const present = namesWithValues(`RESEND_API_KEY=${secret}\n`);
    const lines = envReport(
      ["RESEND_API_KEY", "TURNSTILE_SECRET_KEY", "CONTACT_TO_EMAIL"],
      present,
      { CONTACT_TO_EMAIL: secret },
    );
    expect(lines).toEqual([
      "ok RESEND_API_KEY",
      "missing TURNSTILE_SECRET_KEY",
      "ok CONTACT_TO_EMAIL",
    ]);
    expect(lines.join("\n")).not.toContain(secret);
  });

  it("REQ-SEC-01 .env.example still lists the seven names and no value", () => {
    const example = readFileSync(".env.example", "utf8");
    expect(exampleNames(example)).toEqual([
      "RESEND_API_KEY",
      "TURNSTILE_SECRET_KEY",
      "CONTACT_TO_EMAIL",
      "CONTACT_FROM_EMAIL",
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
      "NEXT_PUBLIC_POSTHOG_KEY",
      "NEXT_PUBLIC_POSTHOG_HOST",
    ]);
    expect(namesWithValues(example).size).toBe(0);
  });
});

describe("the values a build would see", () => {
  it("REQ-SEC-03 every .env file next build reads, in @next/env 16.4.5's order, the first that sets a name winning", () => {
    expect(BUILD_ENV_FILES).toEqual([
      ".env.production.local",
      ".env.local",
      ".env.production",
      ".env",
    ]);
    const values = firstValues([
      "A=from-production-local\n",
      "A=from-local\nB=from-local\nC=\n",
      "C=from-production\n",
      "D=from-env\nB=from-env\n",
    ]);
    expect(Object.fromEntries(values)).toEqual({
      A: "from-production-local",
      B: "from-local",
      C: "from-production",
      D: "from-env",
    });
  });

  it("REQ-SEC-03 the process environment wins over the file, and an empty value counts as unset", () => {
    const merged = effectiveValues(
      ["A", "B", "C", "D"],
      values({ A: "file", B: "file", C: "  " }),
      { A: "process", B: "", D: " padded " },
    );
    expect(Object.fromEntries(merged)).toEqual({
      A: "process",
      B: "file",
      D: "padded",
    });
  });

  it("REQ-SEC-03 Production is Vercel's VERCEL_ENV or the --env flag, and nothing else", () => {
    expect(isProductionRun([], {})).toBe(false);
    expect(isProductionRun([], { VERCEL_ENV: "production" })).toBe(true);
    expect(isProductionRun([], { VERCEL_ENV: "preview" })).toBe(false);
    expect(isProductionRun([], { NODE_ENV: "production" })).toBe(false);
    expect(isProductionRun(["--guard", "--env", "production"], {})).toBe(true);
    expect(isProductionRun(["--env=production"], {})).toBe(true);
    expect(
      isProductionRun(["--env", "preview"], { VERCEL_ENV: "production" }),
    ).toBe(false);
  });
});

describe("key placement", () => {
  it("REQ-SEC-03 the published test keys are the ones the handler refuses in Production", () => {
    // src/lib/env.ts holds the same list for the handler. Its quoted values
    // of that shape, in file order: five site keys, then three secrets.
    const handler = readFileSync("src/lib/env.ts", "utf8");
    const listed = [...handler.matchAll(/"([123]x0{10,}[A-F]{2})"/g)].map(
      (match) => match[1],
    );
    expect(listed).toEqual([
      ...TURNSTILE_TEST_KEYS.siteKeys,
      ...TURNSTILE_TEST_KEYS.secrets,
    ]);
    expect(TURNSTILE_TEST_KEYS.siteKeys).toHaveLength(5);
    expect(TURNSTILE_TEST_KEYS.secrets).toHaveLength(3);
  });

  it("REQ-SEC-03 names with no value are never a breach, in Production or outside it", () => {
    expect(placementBreaches(values({}), true)).toEqual([]);
    expect(placementBreaches(values({}), false)).toEqual([]);
    expect(
      placementBreaches(values({ RESEND_API_KEY: "re_fixture" }), false),
    ).toEqual([]);
  });

  it.each([
    ...TURNSTILE_TEST_KEYS.siteKeys.map((key) => [
      TURNSTILE_SITE_KEY_NAME,
      key,
    ]),
    ...TURNSTILE_TEST_KEYS.secrets.map((key) => [TURNSTILE_SECRET_NAME, key]),
  ])(
    "REQ-SEC-03 a published test value in %s fails in Production and passes outside it (%s)",
    (name, key) => {
      expect(placementBreaches(values({ [name]: key }), true)).toEqual([
        `breach ${name}: a published Turnstile test value in Production`,
      ]);
      expect(placementBreaches(values({ [name]: key }), false)).toEqual([]);
    },
  );

  it("REQ-SEC-03 a real Turnstile key fails outside Production and passes in it", () => {
    const real = values({
      [TURNSTILE_SITE_KEY_NAME]: REAL_SITE_KEY,
      [TURNSTILE_SECRET_NAME]: REAL_SECRET,
    });
    expect(placementBreaches(real, false)).toEqual([
      `breach ${TURNSTILE_SITE_KEY_NAME}: outside Production only a published Turnstile test value is allowed`,
      `breach ${TURNSTILE_SECRET_NAME}: outside Production only a published Turnstile test value is allowed`,
    ]);
    expect(placementBreaches(real, true)).toEqual([]);
  });

  it("REQ-SEC-03 a test secret in the site key's place is not a test site key", () => {
    expect(
      placementBreaches(
        values({ [TURNSTILE_SITE_KEY_NAME]: PASS_SECRET }),
        false,
      ),
    ).toHaveLength(1);
  });

  it("REQ-PRIV-05 a PostHog key outside Production fails unless it is the test placeholder", () => {
    expect(POSTHOG_TEST_PLACEHOLDER).toBe("test-placeholder-not-a-key");
    expect(POSTHOG_TEST_PLACEHOLDER).not.toMatch(/^phc_/);
    expect(
      placementBreaches(values({ [POSTHOG_KEY_NAME]: REAL_TOKEN }), false),
    ).toEqual([
      `breach ${POSTHOG_KEY_NAME}: set outside Production, where it stays unset or holds the test placeholder`,
    ]);
    expect(
      placementBreaches(
        values({ [POSTHOG_KEY_NAME]: POSTHOG_TEST_PLACEHOLDER }),
        false,
      ),
    ).toEqual([]);
    expect(
      placementBreaches(values({ [POSTHOG_KEY_NAME]: REAL_TOKEN }), true),
    ).toEqual([]);
    // The host alone is not a key.
    expect(
      placementBreaches(
        values({ NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com" }),
        false,
      ),
    ).toEqual([]);
  });

  it("REQ-SEC-01 a breach line names the variable and the rule, never the value", () => {
    const lines = [
      ...placementBreaches(
        values({
          [TURNSTILE_SITE_KEY_NAME]: REAL_SITE_KEY,
          [TURNSTILE_SECRET_NAME]: REAL_SECRET,
          [POSTHOG_KEY_NAME]: REAL_TOKEN,
        }),
        false,
      ),
      ...placementBreaches(
        values({
          [TURNSTILE_SITE_KEY_NAME]: PASS_SITE_KEY,
          [TURNSTILE_SECRET_NAME]: PASS_SECRET,
        }),
        true,
      ),
    ];
    expect(lines).toHaveLength(5);
    const output = lines.join("\n");
    for (const value of [
      REAL_SITE_KEY,
      REAL_SECRET,
      REAL_TOKEN,
      PASS_SITE_KEY,
      PASS_SECRET,
    ]) {
      expect(output).not.toContain(value);
    }
  });
});

describe("the guard on the command line", () => {
  const script = resolve("scripts/check-env.mjs");
  const example = readFileSync(".env.example", "utf8");

  // Runs the script in a folder of its own, with its own .env.local (and any
  // other .env files given) and none of this machine's values for the seven
  // names or VERCEL_ENV.
  function run(args, local, env = {}, files = {}) {
    const dir = mkdtempSync(join(tmpdir(), "env-guard-"));
    try {
      writeFileSync(join(dir, ".env.example"), example);
      if (local !== null) writeFileSync(join(dir, ".env.local"), local);
      for (const [file, text] of Object.entries(files)) {
        writeFileSync(join(dir, file), text);
      }
      const clean = { ...process.env };
      for (const name of [...exampleNames(example), "VERCEL_ENV"]) {
        delete clean[name];
      }
      const result = spawnSync(process.execPath, [script, ...args], {
        cwd: dir,
        env: { ...clean, ...env },
        encoding: "utf8",
        timeout: 30_000,
      });
      return { status: result.status, output: result.stdout + result.stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("REQ-SEC-03 passes with every name missing, with and without a .env.local", () => {
    expect(run(["--guard"], null)).toEqual({
      status: 0,
      output: "ok env guard (outside Production)\n",
    });
    expect(run(["--guard"], "").status).toBe(0);
    expect(run(["--guard", "--env", "production"], null)).toEqual({
      status: 0,
      output: "ok env guard (Production)\n",
    });
  });

  it("REQ-SEC-03 passes in development with the published test keys and the placeholder", () => {
    const local = [
      `${TURNSTILE_SITE_KEY_NAME}=${PASS_SITE_KEY}`,
      `${TURNSTILE_SECRET_NAME}="${PASS_SECRET}"`,
      `${POSTHOG_KEY_NAME}=${POSTHOG_TEST_PLACEHOLDER}`,
      "CONTACT_TO_EMAIL=hello@example.com",
      "",
    ].join("\n");
    expect(run(["--guard"], local).status).toBe(0);
  });

  it("REQ-SEC-03 REQ-SEC-01 exits 1 on a real key in development and prints names only", () => {
    const local = [
      `${TURNSTILE_SITE_KEY_NAME}=${REAL_SITE_KEY}`,
      `${TURNSTILE_SECRET_NAME}=${REAL_SECRET}`,
      `${POSTHOG_KEY_NAME}=${REAL_TOKEN}`,
      "",
    ].join("\n");
    const { status, output } = run(["--guard"], local);
    expect(status).toBe(1);
    expect(output).toContain(`breach ${TURNSTILE_SITE_KEY_NAME}:`);
    expect(output).toContain(`breach ${TURNSTILE_SECRET_NAME}:`);
    expect(output).toContain(`breach ${POSTHOG_KEY_NAME}:`);
    expect(output).toContain("FAIL env guard (outside Production): 3 keys");
    for (const value of [REAL_SITE_KEY, REAL_SECRET, REAL_TOKEN]) {
      expect(output).not.toContain(value);
    }
    // The guard reports placement only: no ok or missing lines.
    expect(output).not.toMatch(/^(?:ok|missing) [A-Z]/m);
  });

  it("REQ-SEC-03 checks a key in every .env file the build reads, not only .env.local", () => {
    const real = `${POSTHOG_KEY_NAME}=${REAL_TOKEN}\n`;
    for (const file of [".env.production.local", ".env.production", ".env"]) {
      const { status, output } = run(["--guard"], null, {}, { [file]: real });
      expect(status, file).toBe(1);
      expect(output, file).toContain(`breach ${POSTHOG_KEY_NAME}:`);
      expect(output, file).not.toContain(REAL_TOKEN);
    }
    // The build would take the placeholder from the earlier file, so the
    // real key in the later one is not what it uses.
    expect(
      run(
        ["--guard"],
        null,
        {},
        {
          ".env.production.local": `${POSTHOG_KEY_NAME}=${POSTHOG_TEST_PLACEHOLDER}\n`,
          ".env": real,
        },
      ).status,
    ).toBe(0);
  });

  it("REQ-SEC-03 exits 1 on a published test key when Vercel says Production, and passes real keys there", () => {
    const production = { VERCEL_ENV: "production" };
    const withTestKeys = run(["--guard"], null, {
      ...production,
      [TURNSTILE_SITE_KEY_NAME]: PASS_SITE_KEY,
      [TURNSTILE_SECRET_NAME]: PASS_SECRET,
    });
    expect(withTestKeys.status).toBe(1);
    expect(withTestKeys.output).toContain(
      "FAIL env guard (Production): 2 keys",
    );
    expect(withTestKeys.output).not.toContain(PASS_SECRET);
    expect(
      run(["--guard"], null, {
        ...production,
        [TURNSTILE_SITE_KEY_NAME]: REAL_SITE_KEY,
        [TURNSTILE_SECRET_NAME]: REAL_SECRET,
        [POSTHOG_KEY_NAME]: REAL_TOKEN,
      }).status,
    ).toBe(0);
    // The same real keys on a preview build stop it.
    expect(
      run(["--guard"], null, {
        VERCEL_ENV: "preview",
        [TURNSTILE_SECRET_NAME]: REAL_SECRET,
      }).status,
    ).toBe(1);
  });

  it("REQ-SEC-01 the plain run keeps its ok and missing lines, shows a breach and exits 0 unless --strict", () => {
    const local = `${POSTHOG_KEY_NAME}=${REAL_TOKEN}\nRESEND_API_KEY=re_fixture\n`;
    const plain = run([], local);
    expect(plain.status).toBe(0);
    expect(plain.output.trimEnd().split("\n")).toEqual([
      "ok RESEND_API_KEY",
      "missing TURNSTILE_SECRET_KEY",
      "missing CONTACT_TO_EMAIL",
      "missing CONTACT_FROM_EMAIL",
      "missing NEXT_PUBLIC_TURNSTILE_SITE_KEY",
      `ok ${POSTHOG_KEY_NAME}`,
      "missing NEXT_PUBLIC_POSTHOG_HOST",
      `breach ${POSTHOG_KEY_NAME}: set outside Production, where it stays unset or holds the test placeholder`,
      "key placement (outside Production): 1 breach",
    ]);
    expect(plain.output).not.toContain(REAL_TOKEN);
    expect(run(["--strict"], local).status).toBe(1);
    const clean = run([], null);
    expect(clean.status).toBe(0);
    expect(clean.output).toContain("key placement (outside Production): ok");
  });
});

describe("the build the browser tests run against", () => {
  const script = resolve("scripts/build-e2e.mjs");

  it("REQ-SEC-03 REQ-PRIV-05 its values are public test values: they pass the guard outside Production and stop a Production build", () => {
    expect(E2E_BUILD_ENV).toEqual({
      [TURNSTILE_SITE_KEY_NAME]: PASS_SITE_KEY,
      [POSTHOG_KEY_NAME]: POSTHOG_TEST_PLACEHOLDER,
      [POSTHOG_HOST_NAME]: "https://eu.i.posthog.com",
    });
    expect(placementBreaches(values(E2E_BUILD_ENV), false)).toEqual([]);
    expect(placementBreaches(values(E2E_BUILD_ENV), true)).toEqual([
      `breach ${TURNSTILE_SITE_KEY_NAME}: a published Turnstile test value in Production`,
    ]);
    // The host is the one the analytics code falls back to by itself.
    expect(readFileSync("src/lib/analytics/public-env.ts", "utf8")).toContain(
      `"${E2E_BUILD_ENV[POSTHOG_HOST_NAME]}"`,
    );
    // Every name is a public one that .env.example lists.
    const listed = exampleNames(readFileSync(".env.example", "utf8"));
    for (const name of Object.keys(E2E_BUILD_ENV)) {
      expect(name.startsWith("NEXT_PUBLIC_")).toBe(true);
      expect(listed).toContain(name);
    }
  });

  it("REQ-FORM-02 REQ-PRIV-05 a build is the e2e build only when its client files hold both test values", () => {
    const siteKey = `let k="${PASS_SITE_KEY}"`;
    const placeholder = `let p="${POSTHOG_TEST_PLACEHOLDER}"`;
    expect(e2eValuesMissing([siteKey, placeholder])).toEqual([]);
    expect(e2eValuesMissing([`${siteKey};${placeholder}`])).toEqual([]);
    expect(e2eValuesMissing([siteKey])).toEqual([POSTHOG_KEY_NAME]);
    expect(e2eValuesMissing([placeholder])).toEqual([TURNSTILE_SITE_KEY_NAME]);
    expect(e2eValuesMissing(["let k=void 0"])).toEqual([
      TURNSTILE_SITE_KEY_NAME,
      POSTHOG_KEY_NAME,
    ]);
    expect(e2eValuesMissing([])).toHaveLength(2);
  });

  // Runs --check in a folder of its own that holds a stand-in build.
  function check(chunks) {
    const dir = mkdtempSync(join(tmpdir(), "e2e-build-"));
    try {
      if (chunks !== null) {
        mkdirSync(join(dir, ".next", "static", "chunks"), { recursive: true });
        writeFileSync(join(dir, ".next", "BUILD_ID"), "fixture");
        chunks.forEach((source, index) =>
          writeFileSync(
            join(dir, ".next", "static", "chunks", `${index}.js`),
            source,
          ),
        );
      }
      const result = spawnSync(process.execPath, [script, "--check"], {
        cwd: dir,
        encoding: "utf8",
        timeout: 30_000,
      });
      return { status: result.status, output: result.stdout + result.stderr };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("REQ-FORM-02 --check passes the e2e build and stops a run against any other, saying how to make it", () => {
    expect(
      check([`a("${PASS_SITE_KEY}")`, `b("${POSTHOG_TEST_PLACEHOLDER}")`]),
    ).toEqual({ status: 0, output: "ok e2e build\n" });

    const plain = check(["a(void 0)", "b(void 0)"]);
    expect(plain.status).toBe(1);
    expect(plain.output).toContain(TURNSTILE_SITE_KEY_NAME);
    expect(plain.output).toContain(POSTHOG_KEY_NAME);
    expect(plain.output).toContain("run pnpm build:e2e");

    const none = check(null);
    expect(none.status).toBe(1);
    expect(none.output).toContain("no production build in .next");
  });
});
