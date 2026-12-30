import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { chunkFiles } from "../../scripts/budget-lib.mjs";
import { e2eValuesMissing } from "../../scripts/env-lib.mjs";
import { contactFormCopy } from "../../src/content/contact-form";
import {
  ANALYTICS_HOSTS as POLICY_ANALYTICS_HOSTS,
  securityHeaders,
  TURNSTILE_HOST as POLICY_TURNSTILE_HOST,
} from "../../src/lib/security-headers";
import { asVisitor, interceptAnalytics, kindsOf } from "../support/analytics";
import { mockContact, SENT } from "../support/contact";
import { waitForHydration } from "../support/interface";
import { waitForLift } from "../support/loader";
import {
  hydrationErrors,
  ownConsoleErrors,
  runAnalytics,
  answerCard,
  sendForm,
  tryMenu,
  tryPalette,
  trySound,
  expectWorkers,
  watchPolicy,
} from "../support/policy";
import { asTier2, CANVAS, waitForFieldShown } from "../support/tiers";

// The content security policy on the home page of the production build, headed,
// on this machine's GPU (REQ-SEC-02): the twin of the gate's
// e2e/security.spec.ts for the two live tiers. Headless, the gate reaches them
// through whatever the browser gives it; here WebGPU and WebGL2 run on the real
// adapter, with the loader's cover, the recorder and the ripple a sent message
// plays, and the page must report no violation.
//
// It needs the e2e build (pnpm build:e2e): a build made without its public
// test values shows no form and runs no analytics. The form's request is
// answered in the browser, so nothing reaches the handler, whatever settings
// this server was started with.

const CHUNKS_DIR = join(".next", "static", "chunks");
// The ripple runs 1.8 s (src/engine/runtime/ripple.ts); past its end.
const RIPPLE_SEEN_MS = 2_500;

test.beforeAll(() => {
  if (!existsSync(CHUNKS_DIR)) {
    throw new Error("No production build in .next: run pnpm build:e2e first");
  }
  const missing = e2eValuesMissing(
    chunkFiles(CHUNKS_DIR).map((file) => readFileSync(file, "utf8")),
  );
  if (missing.length > 0) {
    throw new Error(
      `The build in .next was made without the test value of ${missing.join(" and ")}: run pnpm build:e2e first`,
    );
  }
});

const hostOf = (origin: string) => new URL(origin).host;
const OUTSIDE = [
  ...POLICY_ANALYTICS_HOSTS.map(hostOf),
  hostOf(POLICY_TURNSTILE_HOST),
].sort();

const SETUPS = [
  { tier: 1, reason: "probe-pass", backend: "WebGPU", hideWebGpu: false },
  { tier: 2, reason: "no-webgpu", backend: "WebGL2", hideWebGpu: true },
] as const;

for (const setup of SETUPS) {
  test(`REQ-SEC-02 no policy violation on the home page on tier ${setup.tier}, ${setup.backend} on the real GPU: the loader's cover, the live field, the menu, the palette, sound, the form with Cloudflare's own widget, the ripple, the card and analytics with its recorder`, async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    await asVisitor(context);
    const log = await interceptAnalytics(context);
    const mock = await mockContact(page);
    if (baseURL === undefined) throw new Error("The config sets no baseURL");
    const watch = await watchPolicy(page, baseURL);
    if (setup.hideWebGpu) await asTier2(page);

    // The page as it is served, under the production policy.
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    const headers = response?.headers() ?? {};
    for (const { key, value } of securityHeaders("production")) {
      expect(headers[key.toLowerCase()], key).toBe(value);
    }

    await waitForLift(page);
    // The title names the tier, so the tier is asserted: a probe that found
    // this PC slow would otherwise pass as tier 2 under a tier 1 title.
    expect(await waitForFieldShown(page)).toEqual({
      tier: setup.tier,
      reason: setup.reason,
    });
    await expect(page.locator(CANVAS)).toHaveCount(1);
    await waitForHydration(page);

    await runAnalytics(page, log, { replay: true });
    await tryMenu(page);
    await tryPalette(page);
    const sound = await trySound(page);
    await answerCard(page);
    const widget = await sendForm(page, mock);
    // The live field is drawn and nothing holds it still, so the sent
    // message plays its ripple: the new shader code runs under the policy.
    await expect(page.locator(SENT)).toContainText(contactFormCopy.sent.ripple);
    await page.waitForTimeout(RIPPLE_SEEN_MS);

    const line =
      `policy headed tier ${setup.tier} (${setup.backend}): ${watch.violations.length} violations, ` +
      `${watch.pageErrors.length} page errors, ${watch.consoleErrors.length} console errors, ` +
      `${watch.workers.length} workers; sound ${sound}; ${widget}; analytics ${kindsOf(log.requests)}; ` +
      `outside hosts ${[...watch.outsideHosts].sort().join(", ") || "none"}`;
    console.log(line);
    testInfo.annotations.push({ type: "policy", description: line });

    expect(watch.violations, line).toEqual([]);
    expect(watch.pageErrors, line).toEqual([]);
    expect(hydrationErrors(watch), line).toEqual([]);
    expect(ownConsoleErrors(watch), line).toEqual([]);
    // Neither three.js on either backend nor the recorder beside a live
    // canvas starts a worker: the loader's scene is the only one.
    expectWorkers(watch, baseURL, true, line);
    expect([...watch.outsideHosts].sort(), line).toEqual(OUTSIDE);
    // The recorder ran: a replay piece was sent, to the test.
    expect(
      log.requests.some((request) => request.kind === "replay"),
      line,
    ).toBe(true);
    expect(mock.requests).toHaveLength(1);
  });
}
