import {
  expect,
  type BrowserContext,
  type Frame,
  type Locator,
  type Page,
} from "@playwright/test";

import { contactFormCopy } from "../../src/content/contact-form";
import {
  CONTACT_STATUS,
  type ContactFieldErrors,
  type ContactRole,
  type ServerCode,
} from "../../src/lib/contact/contact-shape";

// The contact form in the gate (phase P6, REQ-FORM-01 to 06). The gate's
// server has no mail or security check settings (playwright.config.ts), so
// the handler answers "not configured" and can send nothing. Every state of
// the form is reached by answering its one request here, in the browser; the
// handler itself is tested apart from the page (src/app/api/contact). The two
// cannot drift: the form's own payload is fed to the handler's parser in
// contact.spec.ts and in contact-shape.test.ts.

/** The handler's address; the form posts nowhere else. */
export const CONTACT_PATH = "/api/contact";

/** Cloudflare's host for the security check: its script and its frame. */
export const TURNSTILE_HOST = /^https:\/\/challenges\.cloudflare\.com\//;
const TURNSTILE_SCRIPT =
  /^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js/;

/** The longest wait for Cloudflare's own widget, which needs the network. */
export const WIDGET_MS = 30_000;

export const FORM = `form[aria-label="${contactFormCopy.name}"]`;
export const FIELDS = "[data-contact-fields]";
export const WIDGET_BOX = "[data-turnstile]";
export const SENT = "[data-contact-sent]";
export const FAILURE = "[data-contact-failure]";

export type FormText = {
  role: ContactRole;
  name: string;
  email: string;
  message: string;
};

/** What a visitor might type. Nobody's real details. */
export const TYPED: FormText = {
  role: "client",
  name: "Robin Example",
  email: "robin@example.com",
  message: "A message typed by the browser tests.\nIts second line.",
};

export function contactForm(page: Page): Locator {
  return page.locator(FORM);
}

export function sendButton(page: Page): Locator {
  return contactForm(page).locator('button[type="submit"]');
}

export function roleLabel(role: ContactRole): string {
  const option = contactFormCopy.role.options.find(({ id }) => id === role);
  if (option === undefined) throw new Error(`no role ${role}`);
  return option.label;
}

export function field(page: Page, name: "name" | "email" | "message"): Locator {
  return contactForm(page).locator(`[name="${name}"]`);
}

export function rolePill(page: Page, role: ContactRole): Locator {
  return contactForm(page).getByRole("radio", {
    name: roleLabel(role),
    exact: true,
  });
}

/**
 * The form once its island has hydrated: Send is disabled in the static HTML
 * and enabled only then, so a press before this would do nothing.
 */
export async function formReady(page: Page): Promise<Locator> {
  const form = contactForm(page);
  await expect(sendButton(page)).toBeEnabled();
  return form;
}

/** Fills the form as a visitor would: the role by its pill, then each field. */
export async function fillForm(
  page: Page,
  text: Partial<FormText> = TYPED,
): Promise<void> {
  if (text.role !== undefined) {
    // The pill is the radio's label; a press on its words chooses it.
    await contactForm(page)
      .getByText(roleLabel(text.role), { exact: true })
      .click();
    await expect(rolePill(page, text.role)).toBeChecked();
  }
  for (const name of ["name", "email", "message"] as const) {
    const value = text[name];
    if (value !== undefined) await field(page, name).fill(value);
  }
}

/** The form still holds what was typed: no ending but a send clears it. */
export async function expectTyped(
  page: Page,
  text: FormText = TYPED,
): Promise<void> {
  await expect(rolePill(page, text.role)).toBeChecked();
  for (const name of ["name", "email", "message"] as const) {
    await expect(field(page, name)).toHaveValue(text[name]);
  }
}

/** One request the form made to the handler. */
export type ContactRequest = {
  method: string;
  contentType: string | null;
  /** The body as sent. */
  raw: string;
  /** The body read as JSON, or undefined when it is not JSON. */
  body: unknown;
};

/**
 * What the test answers the form with. ok and code are the handler's own
 * answers, with its statuses. drop ends the connection with no answer, as a
 * lost network does after the request has left. hold gives no answer until
 * release() is called. raw answers with any status and body.
 */
export type ContactReply =
  | { kind: "ok" }
  | { kind: "code"; code: ServerCode; fields?: ContactFieldErrors }
  | { kind: "drop" }
  | { kind: "hold" }
  | { kind: "raw"; status: number; body: string; contentType?: string };

export type ContactMock = {
  requests: ContactRequest[];
  /** Changes the answer for the requests that follow. */
  reply(next: ContactReply): void;
  /** Answers every held request with this, and the ones that follow. */
  release(next?: ContactReply): void;
};

/**
 * Answers the form's requests to the handler in the browser, so no message
 * reaches the server, and records each one. Call before the form is sent.
 */
export async function mockContact(
  target: Page | BrowserContext,
  first: ContactReply = { kind: "ok" },
): Promise<ContactMock> {
  let reply = first;
  let held: (() => void)[] = [];
  const requests: ContactRequest[] = [];

  await target.route(`**${CONTACT_PATH}`, async (route) => {
    const request = route.request();
    const raw = request.postData() ?? "";
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      body = undefined;
    }
    requests.push({
      method: request.method(),
      contentType: request.headers()["content-type"] ?? null,
      raw,
      body,
    });

    if (reply.kind === "hold") {
      await new Promise<void>((resolve) => {
        held.push(resolve);
      });
    }
    const answer = reply;
    try {
      if (answer.kind === "drop") {
        await route.abort("connectionreset");
      } else if (answer.kind === "raw") {
        await route.fulfill({
          status: answer.status,
          contentType: answer.contentType ?? "application/json",
          body: answer.body,
        });
      } else if (answer.kind === "code") {
        await route.fulfill({
          status: CONTACT_STATUS[answer.code],
          contentType: "application/json",
          headers: { "cache-control": "no-store" },
          body: JSON.stringify(
            answer.fields === undefined
              ? { ok: false, code: answer.code }
              : { ok: false, code: answer.code, fields: answer.fields },
          ),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "cache-control": "no-store" },
          body: JSON.stringify({ ok: true }),
        });
      }
    } catch {
      // The page closed, or left, while its request was held.
    }
  });

  return {
    requests,
    reply(next) {
      reply = next;
    },
    release(next = { kind: "ok" }) {
      reply = next;
      const waiting = held;
      held = [];
      for (const resolve of waiting) resolve();
    },
  };
}

type StubWindow = Window & {
  __turnstileStub?: {
    renders: number;
    resets: number;
    removes: number;
    sizes: string[];
    tokens: string[];
    pass(): void;
    expire(): void;
  };
};

// Stands in for Cloudflare's script: the same three calls the form makes,
// with a token handed over a moment after each render and each reset, as the
// real check does for a visitor it does not doubt. It draws nothing.
function stubSource(auto: boolean): string {
  return `(() => {
  const widgets = new Map();
  let made = 0;
  const log = { renders: 0, resets: 0, removes: 0, sizes: [], tokens: [] };
  const hand = (id) => {
    const options = widgets.get(id);
    if (!options) return;
    made += 1;
    const token = "stub-token-" + made;
    log.tokens.push(token);
    options.callback(token);
  };
  const later = (id) => { if (${auto ? "true" : "false"}) setTimeout(() => hand(id), 30); };
  log.pass = () => { for (const id of widgets.keys()) hand(id); };
  log.expire = () => { for (const options of widgets.values()) options["expired-callback"](); };
  window.__turnstileStub = log;
  window.turnstile = {
    render(container, options) {
      const id = "stub-widget-" + (log.renders + 1);
      widgets.set(id, options);
      log.renders += 1;
      log.sizes.push(options.size);
      later(id);
      return id;
    },
    reset(id) { log.resets += 1; later(id); },
    remove(id) { log.removes += 1; widgets.delete(id); },
  };
})();`;
}

/**
 * Serves a stand-in for the security check's script, so a spec that is not
 * about Cloudflare's own widget needs no network and waits for nobody. With
 * auto off, no token arrives until the test calls passCheck. Nothing else is
 * let through to Cloudflare's host. Call before page.goto.
 */
export async function stubTurnstile(
  target: Page | BrowserContext,
  { auto = true }: { auto?: boolean } = {},
): Promise<void> {
  await target.route(TURNSTILE_HOST, async (route) => {
    try {
      if (TURNSTILE_SCRIPT.test(route.request().url())) {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript",
          body: stubSource(auto),
        });
      } else {
        await route.abort("blockedbyclient");
      }
    } catch {
      // The page closed while its request was being answered.
    }
  });
}

/** The security check's script cannot be loaded, as behind a content blocker. Call before page.goto. */
export async function blockTurnstile(
  target: Page | BrowserContext,
): Promise<void> {
  await target.route(TURNSTILE_HOST, async (route) => {
    try {
      await route.abort("blockedbyclient");
    } catch {
      // The page closed while its request was being refused.
    }
  });
}

/** What the stand-in was asked to do so far. */
export function readStub(page: Page) {
  return page.evaluate(() => {
    const stub = (window as StubWindow).__turnstileStub;
    if (stub === undefined) throw new Error("The stand-in has not loaded");
    return {
      renders: stub.renders,
      resets: stub.resets,
      removes: stub.removes,
      sizes: [...stub.sizes],
      tokens: [...stub.tokens],
    };
  });
}

/** Waits until the stand-in has loaded and the form has rendered its widget. */
export async function stubRendered(page: Page): Promise<void> {
  await page.waitForFunction(
    () => ((window as StubWindow).__turnstileStub?.renders ?? 0) > 0,
  );
}

/** Hands the form a token from the stand-in, as a check that has just passed. */
export async function passCheck(page: Page): Promise<void> {
  await page.evaluate(() => (window as StubWindow).__turnstileStub?.pass());
}

/** Cloudflare's own frame, once the real widget is in the page. */
export function turnstileFrame(page: Page): Frame | null {
  return (
    page
      .frames()
      .find(
        (frame) => TURNSTILE_HOST.test(frame.url()) && !frame.isDetached(),
      ) ?? null
  );
}

/**
 * Waits for Cloudflare's own widget. It lives in a closed shadow root, so it
 * is found among the page's frames, not by a locator. Fails with words that
 * say the network is needed, since nothing of the site's can be wrong when
 * Cloudflare does not answer.
 */
export async function realWidget(page: Page): Promise<Frame> {
  await expect
    .poll(() => turnstileFrame(page) !== null, {
      message:
        "Cloudflare's security check did not arrive from challenges.cloudflare.com: this test loads the real widget and needs the network",
      timeout: WIDGET_MS,
    })
    .toBe(true);
  const frame = turnstileFrame(page);
  if (frame === null) throw new Error("The security check's frame left again");
  return frame;
}
