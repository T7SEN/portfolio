import { expect, test } from "@playwright/test";

import {
  firstLoadScripts,
  FORM_ROUTES,
  SECRET_NAMES,
} from "../scripts/budget-lib.mjs";
import {
  CONTACT_LIMITS,
  CONTACT_STATUS,
  readAnswer,
} from "../src/lib/contact/contact-shape";
import {
  ANALYTICS_HOSTS as POLICY_ANALYTICS_HOSTS,
  securityHeaders,
  TURNSTILE_HOST as POLICY_TURNSTILE_HOST,
} from "../src/lib/security-headers";
import { asVisitor, interceptAnalytics, kindsOf } from "./support/analytics";
import { CONTACT_PATH, mockContact, TYPED } from "./support/contact";
import { waitForHydration } from "./support/interface";
import { LIFT_TIMEOUT_MS, waitForLift } from "./support/loader";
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
} from "./support/policy";
import { ROUTES } from "./support/routes";
import { ENGINE_TIMEOUT_MS, waitForField } from "./support/tiers";

// The headers and the content security policy on the production build
// (REQ-SEC-02), at 1280 and 375 px, and the handler's own answers on a server
// with no settings. Every page is static, so the policy is the static one:
// inline scripts allowed, every other directive tight
// (src/lib/security-headers.ts). The headed twin, on the real GPU's two tiers,
// is e2e/headed/security.spec.ts.

// Each sweep below is a whole visit: Cloudflare's own widget, the sound's
// recording, the recorder, and on the home page the loader and the live
// field. They run one after another in each project, so they do not starve
// each other, or the rest of the gate, of the one GPU.
test.describe.configure({ mode: "default" });

const POLICY = securityHeaders("production");

function expectHeaders(headers: Record<string, string>, where: string) {
  for (const { key, value } of POLICY) {
    expect(headers[key.toLowerCase()], `${where}: ${key}`).toBe(value);
  }
  // The host sends its own; a second one from the app could bind every
  // subdomain.
  expect(
    headers["strict-transport-security"],
    `${where}: Strict-Transport-Security`,
  ).toBeUndefined();
}

test("REQ-SEC-02 every route, a missing page, the handler and the build's own files answer with the policy and the four headers, and the app sets no Strict-Transport-Security", async ({
  request,
}) => {
  // The production policy, never the development server's looser one.
  const policy = POLICY.find(
    ({ key }) => key === "Content-Security-Policy",
  )?.value;
  expect(policy).toContain("script-src 'self' 'unsafe-inline'");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).not.toContain("'unsafe-eval'");
  expect(policy).not.toContain("ws:");
  expect(policy).not.toMatch(/'nonce-|'sha(?:256|384|512)-/);

  let html = "";
  for (const { path } of ROUTES) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expectHeaders(response.headers(), path);
    if (path === "/") html = await response.text();
  }

  const missing = await request.get("/work/no-such-study");
  expect(missing.status()).toBe(404);
  expectHeaders(missing.headers(), "a missing page");

  const handler = await request.get(CONTACT_PATH);
  expectHeaders(handler.headers(), "the handler");

  const script = firstLoadScripts(html)[0];
  if (script === undefined) throw new Error("The home page asks for no script");
  for (const file of [script, "/icon.svg", "/brand/t7sen-purple.svg"]) {
    const response = await request.get(file);
    expect(response.status(), file).toBe(200);
    expectHeaders(response.headers(), file);
  }
});

// What a page may ask outside the site itself: the analytics service's two
// hosts, answered by the test, and, where the form is, Cloudflare's.
const hostOf = (origin: string) => new URL(origin).host;
const ANALYTICS = POLICY_ANALYTICS_HOSTS.map(hostOf);
const TURNSTILE = hostOf(POLICY_TURNSTILE_HOST);

for (const route of ROUTES) {
  const hasForm = FORM_ROUTES.includes(route.path);
  test(`REQ-SEC-02 no policy violation on any route and every page hydrates: ${route.path}, through the menu, the palette, sound, ${hasForm ? "the form with Cloudflare's own widget, " : ""}the card and analytics`, async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    test.setTimeout(
      (route.hasField ? LIFT_TIMEOUT_MS + ENGINE_TIMEOUT_MS : 0) + 150_000,
    );
    await asVisitor(context);
    const log = await interceptAnalytics(context);
    const mock = await mockContact(page);
    if (baseURL === undefined) throw new Error("The config sets no baseURL");
    const watch = await watchPolicy(page, baseURL);

    // The page as it is served, the loader's inline script and its cover
    // on the home page included: they are part of what the policy allows.
    const response = await page.goto(route.path);
    expect(response?.status()).toBe(200);
    if (route.hasField) {
      await waitForLift(page);
      await waitForField(page);
    }
    await waitForHydration(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await runAnalytics(page, log);
    await tryMenu(page);
    await tryPalette(page);
    const sound = await trySound(page);
    // The card first, so the sweep covers it before the form's sent state.
    await answerCard(page);
    const widget = hasForm ? await sendForm(page, mock) : "no form";
    await page.waitForTimeout(500);

    const line =
      `policy ${testInfo.project.name} ${route.path}: ${watch.violations.length} violations, ` +
      `${watch.pageErrors.length} page errors, ${watch.consoleErrors.length} console errors, ` +
      `${watch.workers.length} workers; sound ${sound}; ${widget}; analytics ${kindsOf(log.requests)}; ` +
      `outside hosts ${[...watch.outsideHosts].sort().join(", ") || "none"}`;
    console.log(line);
    testInfo.annotations.push({ type: "policy", description: line });

    expect(watch.violations, line).toEqual([]);
    expect(watch.pageErrors, line).toEqual([]);
    expect(hydrationErrors(watch), line).toEqual([]);
    expect(ownConsoleErrors(watch), line).toEqual([]);
    // The loader's scene, where the cover showed, and no other worker.
    expectWorkers(watch, baseURL, route.path === "/", line);
    // The security check loads only where the form is, as the privacy page
    // says, and no page asks any other outside host.
    expect([...watch.outsideHosts].sort(), line).toEqual(
      [...ANALYTICS, ...(hasForm ? [TURNSTILE] : [])].sort(),
    );
  });
}

test("REQ-FORM-06 REQ-FORM-04 the handler fails closed and names each refusal: with no settings 503 not-configured, an oversized body 413, a wrong type 415, a wrong shape 400, GET 405", async ({
  request,
}, testInfo) => {
  // Only ever against the gate's own server, whose settings are emptied, so
  // a whole message can go to the handler and nothing can be sent on.
  const env = testInfo.config.webServer?.env ?? {};
  for (const name of SECRET_NAMES) {
    expect(env[name], `${name} is empty for the gate's server`).toBe("");
  }

  const message = {
    id: "3f2b8c1e-6d4a-4b7f-9a53-0c1d2e3f4a5b",
    role: TYPED.role,
    name: TYPED.name,
    email: TYPED.email,
    message: TYPED.message,
    token: "a-token-no-check-ever-sees",
  };
  const json = { "content-type": "application/json" };
  const post = async (data: string, headers: Record<string, string> = json) => {
    const response = await request.post(CONTACT_PATH, { data, headers });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { response, text, answer: readAnswer(body) };
  };
  const expectRefusal = (
    got: Awaited<ReturnType<typeof post>>,
    code: keyof typeof CONTACT_STATUS,
    where: string,
  ) => {
    expect(got.response.status(), where).toBe(CONTACT_STATUS[code]);
    expect(got.answer, where).toMatchObject({ ok: false, code });
    expect(got.response.headers()["cache-control"], where).toBe("no-store");
    expectHeaders(got.response.headers(), where);
    // Nothing that was sent comes back.
    for (const sent of [message.name, message.email, "A message typed"]) {
      expect(got.text, where).not.toContain(sent);
    }
  };

  // A whole, valid message: refused, because this server has no settings.
  expectRefusal(
    await post(JSON.stringify(message)),
    "not-configured",
    "a valid message with no settings",
  );

  // Larger than the cap, cut off before it is read whole.
  const large = await post(
    JSON.stringify({
      ...message,
      message: "m".repeat(CONTACT_LIMITS.bodyBytes + 1),
    }),
  );
  expectRefusal(large, "too-large", "an oversized body");

  expectRefusal(
    await post(JSON.stringify(message), { "content-type": "text/plain" }),
    "wrong-type",
    "a body that is not JSON by its type",
  );
  expectRefusal(
    await post(new URLSearchParams(message).toString(), {
      "content-type": "application/x-www-form-urlencoded",
    }),
    "wrong-type",
    "a form body",
  );

  const empty = await post(JSON.stringify({ id: message.id }));
  expectRefusal(empty, "invalid", "a message with fields missing");
  expect(empty.answer).toMatchObject({
    fields: {
      role: "required",
      name: "required",
      email: "required",
      message: "required",
      token: "required",
    },
  });
  const unknown = await post(JSON.stringify({ ...message, bcc: "x@y.zz" }));
  expectRefusal(unknown, "invalid", "a message with an unknown field");
  expect(unknown.answer).toEqual({ ok: false, code: "invalid", fields: {} });
  expectRefusal(await post("not json"), "invalid", "a body that is not JSON");
  const injected = await post(
    JSON.stringify({ ...message, name: "Robin\r\nBcc: x@y.zz" }),
  );
  expectRefusal(injected, "invalid", "a line break in the name");
  expect(injected.answer).toMatchObject({ fields: { name: "invalid" } });

  // POST only: any other method gets the framework's own refusal.
  for (const method of ["GET", "PUT", "DELETE"] as const) {
    const response = await request.fetch(CONTACT_PATH, { method });
    expect(response.status(), method).toBe(405);
    expectHeaders(response.headers(), `${method} ${CONTACT_PATH}`);
  }
});
