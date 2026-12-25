const NAME = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*(?:=|$)/;

// Names listed in .env.example, in file order. Comments and blank lines are
// skipped; anything after "=" is ignored.
export function exampleNames(exampleText) {
  const names = [];
  for (const line of exampleText.split(/\r?\n/)) {
    const name = line.match(NAME)?.[1];
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

// Every name with a non-empty value in a .env file, with that value, in the
// spellings @next/env reads: "NAME=value" and "NAME: value". The
// values are compared with published test values and never printed
// (REQ-SEC-01): nothing built from this map may reach the output.
export function envValues(envText) {
  const values = new Map();
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(
      /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)(?:\s*=|:\s+)(.*)$/,
    );
    if (!match) continue;
    const raw = match[2].trim();
    const quoted = raw.match(/^(['"`])((?:\\\1|(?!\1).)*)\1/);
    // Unquoted values end at the first "#", with or without a space before
    // it: "KEY= # note" has no value.
    const value = quoted ? quoted[2] : raw.replace(/#.*$/, "").trim();
    if (value.length > 0) values.set(match[1], value);
  }
  return values;
}

// The files `next build` reads, in @next/env 16.4.5's order (dist/index.js,
// loadEnvConfig, with NODE_ENV production): the process's own environment
// beats them all, then the first file that sets a name gives its value.
export const BUILD_ENV_FILES = [
  ".env.production.local",
  ".env.local",
  ".env.production",
  ".env",
];

// One map from the texts of those files, in that order: the first that sets
// a name gives its value. An empty value counts as unset here, though
// @next/env lets it shadow a later file; that can only show a key the build
// would not use, never hide one it would.
export function firstValues(envTexts) {
  const values = new Map();
  for (const text of envTexts) {
    for (const [name, value] of envValues(text)) {
      if (!values.has(name)) values.set(name, value);
    }
  }
  return values;
}

// Names with a non-empty value in a .env file.
export function namesWithValues(envText) {
  return new Set(envValues(envText).keys());
}

// One line per name: "ok NAME" or "missing NAME". Never a value (REQ-SEC-01).
export function envReport(names, present, processEnv = {}) {
  return names.map((name) =>
    present.has(name) || (processEnv[name] ?? "").length > 0
      ? `ok ${name}`
      : `missing ${name}`,
  );
}

// Cloudflare's published Turnstile test keys: public values, not secrets.
// The same list as TURNSTILE_TEST_KEYS in src/lib/env.ts, which the handler
// checks at run time; env-lib.test.mjs reads that file and fails when the two
// differ.
export const TURNSTILE_TEST_KEYS = {
  siteKeys: [
    "1x00000000000000000000AA",
    "2x00000000000000000000AB",
    "1x00000000000000000000BB",
    "2x00000000000000000000BB",
    "3x00000000000000000000FF",
  ],
  secrets: [
    "1x0000000000000000000000000000000AA",
    "2x0000000000000000000000000000000AA",
    "3x0000000000000000000000000000000AA",
  ],
};

// The one value NEXT_PUBLIC_POSTHOG_KEY may hold outside Production, for
// tests that intercept every analytics request. It cannot be taken for a
// real project token.
export const POSTHOG_TEST_PLACEHOLDER = "test-placeholder-not-a-key";

export const TURNSTILE_SITE_KEY_NAME = "NEXT_PUBLIC_TURNSTILE_SITE_KEY";
export const TURNSTILE_SECRET_NAME = "TURNSTILE_SECRET_KEY";
export const POSTHOG_KEY_NAME = "NEXT_PUBLIC_POSTHOG_KEY";
export const POSTHOG_HOST_NAME = "NEXT_PUBLIC_POSTHOG_HOST";

// What scripts/build-e2e.mjs sets for the build the browser tests run
// against: public test values, none a secret. The always-pass site key, so
// the form shows its fields and the check passes on localhost; the
// placeholder, so the analytics code runs while the tests answer every
// request to its hosts themselves; and the EU host that code would use
// anyway. The server's names are left alone.
export const E2E_BUILD_ENV = {
  [TURNSTILE_SITE_KEY_NAME]: TURNSTILE_TEST_KEYS.siteKeys[0],
  [POSTHOG_KEY_NAME]: POSTHOG_TEST_PLACEHOLDER,
  [POSTHOG_HOST_NAME]: "https://eu.i.posthog.com",
};

// The names whose e2e value no built client file holds. A build writes each
// NEXT_PUBLIC value into the code that reads it, so an empty list means the
// build was made with those values. sources is a list of file contents. The
// host is left out: the code holds the same address as its own default.
export function e2eValuesMissing(sources) {
  return [TURNSTILE_SITE_KEY_NAME, POSTHOG_KEY_NAME].filter(
    (name) => !sources.some((source) => source.includes(E2E_BUILD_ENV[name])),
  );
}

// The value a build would see for each name: the process environment first,
// then the .env file, as Next.js loads them. Surrounding space is dropped.
export function effectiveValues(names, fileValues, processEnv = {}) {
  const values = new Map();
  for (const name of names) {
    const fromProcess = (processEnv[name] ?? "").trim();
    const value =
      fromProcess !== "" ? fromProcess : (fileValues.get(name) ?? "").trim();
    if (value !== "") values.set(name, value);
  }
  return values;
}

// "--env production" or "--env=production" on the command line wins;
// otherwise Vercel's VERCEL_ENV, which is production only on the Production
// environment. Anything else, a local build included, is not Production.
export function isProductionRun(argv = [], processEnv = {}) {
  const flag = argv.indexOf("--env");
  const named =
    flag >= 0
      ? argv[flag + 1]
      : argv.find((arg) => arg.startsWith("--env="))?.slice("--env=".length);
  return (named ?? processEnv.VERCEL_ENV) === "production";
}

// Key placement only: a name with no value is never a breach. One line per
// breach, naming the variable and the rule and never a value (REQ-SEC-01).
//   1. Production: no published Turnstile test key, since the always-pass
//      secret accepts any token (REQ-SEC-03).
//   2. Outside Production: a Turnstile key must be a published test key, so a
//      real one never reaches development or a preview (REQ-SEC-03).
//   3. Outside Production: no PostHog key, bar the test placeholder, so no
//      other traffic mixes into the one project (REQ-PRIV-05).
export function placementBreaches(values, production) {
  const breaches = [];
  const turnstile = [
    [TURNSTILE_SITE_KEY_NAME, TURNSTILE_TEST_KEYS.siteKeys],
    [TURNSTILE_SECRET_NAME, TURNSTILE_TEST_KEYS.secrets],
  ];
  for (const [name, testValues] of turnstile) {
    const value = values.get(name);
    if (value === undefined) continue;
    const isTestValue = testValues.includes(value);
    if (production && isTestValue) {
      breaches.push(
        `breach ${name}: a published Turnstile test value in Production`,
      );
    }
    if (!production && !isTestValue) {
      breaches.push(
        `breach ${name}: outside Production only a published Turnstile test value is allowed`,
      );
    }
  }
  const posthog = values.get(POSTHOG_KEY_NAME);
  if (
    !production &&
    posthog !== undefined &&
    posthog !== POSTHOG_TEST_PLACEHOLDER
  ) {
    breaches.push(
      `breach ${POSTHOG_KEY_NAME}: set outside Production, where it stays unset or holds the test placeholder`,
    );
  }
  return breaches;
}
