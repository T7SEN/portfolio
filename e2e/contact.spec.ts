import { expect, test, type Locator, type Page } from "@playwright/test";

import { contactFormCopy } from "../src/content/contact-form";
import { site } from "../src/content/site";
import { REPLAY_BLOCK_CLASS } from "../src/lib/analytics/load-analytics";
import {
  CONTACT_FIELDS,
  CONTACT_STATUS,
  parseContact,
  SERVER_CODES,
  type ContactCode,
  type ContactPayload,
} from "../src/lib/contact/contact-shape";
import {
  ANALYTICS_HOSTS,
  interceptAnalytics,
  withCardAnswered,
} from "./support/analytics";
import { expectNoAxeViolations } from "./support/axe";
import {
  blockTurnstile,
  CONTACT_PATH,
  contactForm,
  expectTyped,
  FAILURE,
  field,
  FIELDS,
  fillForm,
  formReady,
  mockContact,
  passCheck,
  readStub,
  realWidget,
  rolePill,
  sendButton,
  SENT,
  stubRendered,
  stubTurnstile,
  TURNSTILE_HOST,
  TYPED,
  WIDGET_BOX,
  WIDGET_MS,
} from "./support/contact";
import { transitionsDone, withSoundHintSeen } from "./support/interface";
import { withCalmKey, withoutLoader } from "./support/loader";
import { STORY_TIMEOUT_MS, waitForStory } from "./support/story";
import {
  asTier2,
  asTier3,
  ENGINE_TIMEOUT_MS,
  FIELD_FOLLOW_MS,
  waitForField,
  waitForFieldShown,
} from "./support/tiers";

// The contact form on the production build, at 1280 and 375 px:
// the home page's last chapter and /contact hold the same form. The gate's
// server can send nothing (playwright.config.ts), so each state is reached by
// answering the form's one request in the browser (e2e/support/contact.ts);
// the handler's own answers are checked in e2e/security.spec.ts and in its
// unit tests. Unless a test is about Cloudflare's own widget, a stand-in
// serves the security check's script, so no test waits on the network.

// Every tab opens the home page with no loader cover (withoutLoader), sends
// nothing to the analytics service (interceptAnalytics) and belongs to a
// visitor who has answered the analytics card, which would otherwise lie
// over part of the form, and has seen the sound hint, whose fades a scan
// could land in; e2e/consent.spec.ts covers the card.
test.beforeEach(async ({ context }) => {
  await withoutLoader(context);
  await interceptAnalytics(context, { mode: "quiet" });
  await withCardAnswered(context);
  await withSoundHintSeen(context);
});

const copy = contactFormCopy;
const GLOW = "rgb(167, 139, 250)";
// How long a held or refused request is given to show that it never left.
const QUIET_MS = 400;

/** Opens a page that holds the form, with the stand-in check, ready to send. */
async function openForm(page: Page, path: string): Promise<Locator> {
  await stubTurnstile(page);
  await page.goto(path);
  const form = await formReady(page);
  // The check's script is asked for only once the form comes near the
  // screen (D-199), as it does when a visitor scrolls to it.
  await form.scrollIntoViewIfNeeded();
  await stubRendered(page);
  return form;
}

async function expectFailure(page: Page, code: ContactCode): Promise<Locator> {
  const words = copy.failures[code];
  const failure = page.locator(`[data-contact-failure="${code}"]`);
  await expect(failure).toBeVisible();
  // What happened, then what the visitor can do.
  await expect(failure).toContainText(words.text);
  await expect(failure).toContainText(words.next);
  if (words.address) {
    await expect(
      failure.getByRole("link", { name: site.email, exact: true }),
    ).toHaveAttribute("href", `mailto:${site.email}`);
  }
  // One failure at a time, inside the region that announces it.
  await expect(page.locator(FAILURE)).toHaveCount(1);
  await expect(
    contactForm(page).locator('[role="status"]').filter({ has: failure }),
  ).toHaveCount(1);
  return failure;
}

/** Never the sent state: no sent block, none of its words, and Send still there. */
async function expectNotSent(page: Page): Promise<void> {
  await expect(page.locator(SENT)).toHaveCount(0);
  await expect(contactForm(page)).not.toContainText(copy.sent.title);
  await expect(sendButton(page)).toBeVisible();
  await expect(sendButton(page)).toHaveText(copy.send.label);
}

function payloadOf(body: unknown): ContactPayload {
  const parsed = parseContact(body);
  if (!parsed.ok) {
    throw new Error(
      `The form's payload fails the handler's parser: ${JSON.stringify(parsed.fields)}`,
    );
  }
  return parsed.value;
}

for (const code of SERVER_CODES) {
  test(`REQ-FORM-04 each failure family shows its own words and a way forward and never the sent state: the handler's ${CONTACT_STATUS[code]} ${code}`, async ({
    page,
  }) => {
    // A 400 that names no field is a fault of the request, not of what the
    // visitor typed, so it is a failure of its own and marks nothing.
    const mock = await mockContact(page, {
      kind: "code",
      code,
      ...(code === "invalid" ? { fields: {} } : {}),
    });
    const form = await openForm(page, "/contact");
    await fillForm(page);
    await sendButton(page).click();

    const failure = await expectFailure(page, code);
    await expect(failure).toBeFocused();
    await expect(form).toHaveAttribute("data-contact-form", "failed");
    await expectNotSent(page);
    // The text is never cleared by a failure.
    await expectTyped(page);
    expect(mock.requests).toHaveLength(1);
    // A token is single use: the check starts again after the answer.
    await expect.poll(async () => (await readStub(page)).resets).toBe(1);
  });
}

test("REQ-FORM-04 REQ-FORM-06 each failure family shows its own words and a way forward and never the sent state: a 400 that names a field marks that field and moves focus to it", async ({
  page,
}) => {
  const mock = await mockContact(page, {
    kind: "code",
    code: "invalid",
    fields: { email: "invalid" },
  });
  const form = await openForm(page, "/contact");
  await fillForm(page);
  await sendButton(page).click();

  const email = field(page, "email");
  await expect(form).toHaveAttribute("data-contact-form", "invalid");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription(copy.errors.email.invalid);
  await expect(email).toBeFocused();
  await expect(field(page, "name")).toHaveAttribute("aria-invalid", "false");
  await expect(page.locator(FAILURE)).toHaveCount(0);
  await expectNotSent(page);
  await expectTyped(page);
  expect(mock.requests).toHaveLength(1);
});

test("REQ-FORM-04 each failure family shows its own words and a way forward and never the sent state: a dropped connection gives the unknown outcome, and the same message sent again is the same submission", async ({
  page,
}) => {
  const mock = await mockContact(page, { kind: "drop" });
  const form = await openForm(page, "/contact");
  await fillForm(page);
  await sendButton(page).click();

  // The request left and no answer came: the message may have arrived.
  const failure = await expectFailure(page, "unknown");
  await expect(failure).toBeFocused();
  await expect(form).toHaveAttribute("data-contact-form", "unknown");
  await expectNotSent(page);
  await expectTyped(page);
  expect(mock.requests).toHaveLength(1);

  // Sent again unchanged, it keeps its id, so the check and the mail service
  // see one submission; the token is a fresh one.
  mock.reply({ kind: "ok" });
  await sendButton(page).click();
  await expect(page.locator(SENT)).toBeVisible();
  expect(mock.requests).toHaveLength(2);
  const [first, second] = mock.requests.map(({ body }) => payloadOf(body));
  expect(second?.id).toBe(first?.id);
  expect(second?.token).not.toBe(first?.token);
});

for (const [name, reply] of [
  [
    "a page that is not the handler's answer",
    { status: 200, body: "<html><body>ok</body></html>", type: "text/html" },
  ],
  [
    "JSON that is not one of the handler's shapes",
    { status: 200, body: '{"ok":"yes"}', type: "application/json" },
  ],
  [
    "the handler's ok with another status",
    { status: 502, body: '{"ok":true}', type: "application/json" },
  ],
] as const) {
  test(`REQ-FORM-04 each failure family shows its own words and a way forward and never the sent state: ${name} is no answer at all`, async ({
    page,
  }) => {
    await mockContact(page, {
      kind: "raw",
      status: reply.status,
      body: reply.body,
      contentType: reply.type,
    });
    const form = await openForm(page, "/contact");
    await fillForm(page);
    await sendButton(page).click();

    await expectFailure(page, "unknown");
    await expect(form).toHaveAttribute("data-contact-form", "unknown");
    await expectNotSent(page);
    await expectTyped(page);
  });
}

test("REQ-FORM-04 each failure family shows its own words and a way forward and never the sent state: offline, the request never leaves", async ({
  page,
  context,
}) => {
  const mock = await mockContact(page);
  const form = await openForm(page, "/contact");
  await fillForm(page);

  await context.setOffline(true);
  await sendButton(page).click();
  const failure = await expectFailure(page, "offline");
  await expect(failure).toBeFocused();
  await expect(form).toHaveAttribute("data-contact-form", "failed");
  await expectNotSent(page);
  await expectTyped(page);
  await page.waitForTimeout(QUIET_MS);
  expect(mock.requests).toHaveLength(0);

  // Back online, the same press sends, with the token it already held:
  // nothing had left, so the check was never spent.
  await context.setOffline(false);
  await sendButton(page).click();
  await expect(page.locator(SENT)).toBeVisible();
  expect(mock.requests).toHaveLength(1);
  const stub = await readStub(page);
  expect(stub.resets).toBe(0);
  expect(payloadOf(mock.requests[0]?.body).token).toBe(stub.tokens[0]);
});

test("REQ-FORM-04 each failure family shows its own words and a way forward and never the sent state: a security check that cannot load says so before any press, and nothing is sent", async ({
  page,
}) => {
  const mock = await mockContact(page);
  await blockTurnstile(page);
  await page.goto("/contact");
  const form = await formReady(page);

  // Said at once, so Send is never a dead end.
  const failure = await expectFailure(page, "widget-blocked");
  await expect(form).toHaveAttribute("data-contact-form", "failed");
  // It arrived by itself: it takes no focus from the visitor.
  await expect(failure).not.toBeFocused();

  await fillForm(page);
  await sendButton(page).click();
  await expect(await expectFailure(page, "widget-blocked")).toBeFocused();
  await expectNotSent(page);
  await expectTyped(page);
  await page.waitForTimeout(QUIET_MS);
  expect(mock.requests).toHaveLength(0);
});

test("REQ-FORM-04 REQ-FORM-02 Send pressed before the security check has finished waits for its token, then sends with it", async ({
  page,
}) => {
  const mock = await mockContact(page);
  await stubTurnstile(page, { auto: false });
  await page.goto("/contact");
  const form = await formReady(page);
  await stubRendered(page);
  await fillForm(page);

  await sendButton(page).click();
  await expect(form).toHaveAttribute("data-contact-form", "pending");
  await expect(sendButton(page)).toHaveText(copy.send.pending);
  await page.waitForTimeout(QUIET_MS);
  expect(mock.requests).toHaveLength(0);

  await passCheck(page);
  await expect(page.locator(SENT)).toBeVisible();
  expect(mock.requests).toHaveLength(1);
  expect(payloadOf(mock.requests[0]?.body).token).toBe(
    (await readStub(page)).tokens[0],
  );
});

test("REQ-FORM-04 REQ-FORM-02 each failure family shows its own words and a way forward and never the sent state: Send pressed before the security check has handed over a token asks for the check, and nothing is sent", async ({
  page,
}) => {
  const mock = await mockContact(page);
  await stubTurnstile(page, { auto: false });
  await page.goto("/contact");
  const form = await formReady(page);
  await form.scrollIntoViewIfNeeded();
  await stubRendered(page);
  await fillForm(page);

  await sendButton(page).click();
  await expect(form).toHaveAttribute("data-contact-form", "pending");
  // CHECK_WAIT_MS in contact-form-session.ts is 1.5 s.
  const failure = page.locator('[data-contact-failure="check-pending"]');
  await expect(failure).toBeVisible({ timeout: 5_000 });
  await expectFailure(page, "check-pending");
  await expect(failure).toBeFocused();
  // The words say where the check stands from the line that holds focus.
  expect(copy.failures["check-pending"].text).toContain("check below");
  const line = await failure.boundingBox();
  const check = await page.locator(WIDGET_BOX).boundingBox();
  if (line === null || check === null) throw new Error("no box to compare");
  expect(check.y).toBeGreaterThanOrEqual(line.y + line.height);
  await expectNotSent(page);
  await expectTyped(page);
  expect(mock.requests).toHaveLength(0);
});

test("REQ-FORM-01 REQ-FORM-06 a send posts the shared payload shape once, and Send cannot be pressed twice", async ({
  page,
}) => {
  const mock = await mockContact(page, { kind: "hold" });
  const form = await openForm(page, "/contact");
  // Every message the page posts from here on. What analytics sends to its
  // own hosts is consent.spec.ts's.
  const posts: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() === "POST" && !ANALYTICS_HOSTS.test(url)) {
      posts.push(url);
    }
  });
  // Space round the ends is dropped before the send, as the handler does.
  await fillForm(page, { ...TYPED, name: `  ${TYPED.name} ` });
  const send = sendButton(page);

  await send.click();
  await expect(form).toHaveAttribute("data-contact-form", "pending");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await expect(send).toHaveText(copy.send.pending);
  await expect.poll(() => mock.requests.length).toBe(1);

  // A second press, a third, and Enter in a field: still the one request.
  // Forced, since the pill says it is busy and a careful click would wait.
  await send.click({ force: true });
  await send.dispatchEvent("click");
  await field(page, "name").press("Enter");
  await page.waitForTimeout(QUIET_MS);
  expect(mock.requests).toHaveLength(1);
  await expect(form).toHaveAttribute("data-contact-form", "pending");

  mock.release({ kind: "ok" });
  await expect(page.locator(SENT)).toBeVisible();
  await expect(form).toHaveAttribute("data-contact-form", "sent");
  expect(mock.requests).toHaveLength(1);

  const request = mock.requests[0];
  expect(request?.method).toBe("POST");
  expect(request?.contentType).toBe("application/json");
  // Exactly the shared fields: the handler refuses an unknown one.
  expect(Object.keys(request?.body as object).sort()).toEqual(
    [...CONTACT_FIELDS].sort(),
  );
  // The handler's own parser accepts what the form sent, as sent.
  const payload = payloadOf(request?.body);
  expect(request?.body).toEqual(payload);
  // One id a submission, made by the form.
  expect(payload.id).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  expect(payload).toEqual({
    id: payload.id,
    role: TYPED.role,
    name: TYPED.name,
    email: TYPED.email,
    message: TYPED.message,
    token: (await readStub(page)).tokens[0],
  });
  // The request went to the handler and nowhere else.
  expect(posts).toEqual([new URL(CONTACT_PATH, page.url()).href]);
});

test("REQ-FORM-04 only the server's ok shows the sent state, with the name and the address; Send another message gives the empty form back", async ({
  page,
}) => {
  await mockContact(page);
  const form = await openForm(page, "/contact");
  await fillForm(page);
  await sendButton(page).click();

  const sent = page.locator(SENT);
  await expect(sent).toBeVisible();
  await expect(sent).toBeFocused();
  await expect(sent).toContainText(copy.sent.title);
  await expect(sent).toContainText(copy.sent.thanks(TYPED.name, TYPED.email));
  await expect(form.locator(FIELDS)).toHaveCount(0);
  // Announced by the region that was in the page before it.
  await expect(
    form.locator('[role="status"]').filter({ has: sent }),
  ).toHaveCount(1);

  await sent
    .getByRole("button", { name: copy.sent.again, exact: true })
    .click();
  await expect(form).toHaveAttribute("data-contact-form", "idle");
  await expect(sent).toHaveCount(0);
  for (const name of ["name", "email", "message"] as const) {
    await expect(field(page, name)).toHaveValue("");
  }
  await expect(form.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(form.getByRole("radio").first()).toBeFocused();
});

test("REQ-PRIV-03 the sent state carries the replay-blocking class, and nothing outside it repeats what was typed", async ({
  page,
}) => {
  await mockContact(page);
  await openForm(page, "/contact");
  await fillForm(page);
  await sendButton(page).click();

  const sent = page.locator(SENT);
  await expect(sent).toBeVisible();
  // Replays mask inputs, not text, so the block that repeats the name and
  // the address is kept out of them by the class the library reads.
  expect(REPLAY_BLOCK_CLASS).toBe("ph-no-capture");
  await expect(sent).toHaveClass(
    new RegExp(`(?:^|\\s)${REPLAY_BLOCK_CLASS}(?:\\s|$)`),
  );
  await expect(sent).toContainText(TYPED.name);
  await expect(sent).toContainText(TYPED.email);

  const outside = await page.evaluate(
    ({ needles, blocked }) => {
      const found: string[] = [];
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
      );
      for (
        let node = walker.nextNode();
        node !== null;
        node = walker.nextNode()
      ) {
        const text = node.textContent ?? "";
        if (!needles.some((needle) => text.includes(needle))) continue;
        if (node.parentElement?.closest(`.${blocked}`) === null) {
          found.push(text.trim().slice(0, 80));
        }
      }
      return found;
    },
    { needles: [TYPED.name, TYPED.email], blocked: REPLAY_BLOCK_CLASS },
  );
  expect(outside).toEqual([]);
});

/**
 * Waits until the home page's contact chapter is whole: the story reveals
 * its title word by word as it comes into view, and a scan that lands in the
 * reveal reads those words at part strength.
 */
async function contactChapterShown(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const chapter = document.querySelector(
            'main section[data-chapter="contact"]',
          );
          if (chapter === null) return ["no contact chapter"];
          const opacityOf = (element: Element) =>
            getComputedStyle(element).opacity;
          const titles = [
            ...chapter.querySelectorAll(
              "[data-story-title], [data-story-intro]",
            ),
          ].flatMap((title) => [title, ...title.querySelectorAll("*")]);
          return [
            // The title and its words, fully shown.
            ...titles.filter((element) => opacityOf(element) !== "1"),
            // Nothing else partway through a fade.
            ...[...chapter.querySelectorAll("*")].filter(
              (element) => !["0", "1"].includes(opacityOf(element)),
            ),
          ].map(
            (element) =>
              `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}" at ${opacityOf(element)}`,
          );
        }),
      { timeout: 15_000 },
    )
    .toEqual([]);
}

for (const path of ["/contact", "/"]) {
  test(`REQ-A11Y-01 the form on ${path} has zero axe violations empty, with errors, pending, sent and failed`, async ({
    page,
  }) => {
    test.setTimeout(
      ENGINE_TIMEOUT_MS + FIELD_FOLLOW_MS + STORY_TIMEOUT_MS + 30_000,
    );
    // The form is the same on every tier; tier 3 keeps the home page light.
    if (path === "/") await asTier3(page);
    const mock = await mockContact(page, { kind: "hold" });
    await stubTurnstile(page);
    await page.goto(path);
    const form = await formReady(page);
    // The scan is of the page with its still in place and its story
    // started (from the top, as waitForStory needs), so the chapter's title
    // is revealed before the first scan and not during it.
    if (path === "/") {
      await waitForFieldShown(page);
      await waitForStory(page);
    }
    await form.scrollIntoViewIfNeeded();
    await stubRendered(page);
    if (path === "/") await contactChapterShown(page);
    const scan = async (state: string) => {
      await expect(form, state).toHaveAttribute("data-contact-form", state);
      await transitionsDone(page);
      await expectNoAxeViolations(page);
    };

    await scan("idle");

    await sendButton(page).click();
    await scan("invalid");

    await fillForm(page);
    await sendButton(page).click();
    await scan("pending");

    mock.release({ kind: "code", code: "send-failed" });
    await expect(page.locator(FAILURE)).toBeVisible();
    await scan("failed");

    mock.reply({ kind: "drop" });
    await sendButton(page).click();
    await expect(page.locator(FAILURE)).toBeVisible();
    await scan("unknown");

    mock.reply({ kind: "ok" });
    await sendButton(page).click();
    await expect(page.locator(SENT)).toBeVisible();
    await scan("sent");
  });
}

/** The ring a focused control shows: its own, or for a role pill its label's. */
function ringOf(control: Locator) {
  return control.evaluate((element) => {
    const drawn =
      element instanceof HTMLInputElement && element.type === "radio"
        ? (element.closest("label") ?? element)
        : element;
    const style = getComputedStyle(drawn);
    return {
      focusVisible: element.matches(":focus-visible"),
      colour: style.outlineColor,
      style: style.outlineStyle,
      width: style.outlineWidth,
    };
  });
}

async function expectRing(control: Locator, name: string): Promise<void> {
  await expect(control, name).toBeFocused();
  expect(await ringOf(control), name).toEqual({
    focusVisible: true,
    colour: GLOW,
    style: "solid",
    width: "2px",
  });
}

test("REQ-A11Y-02 REQ-FORM-01 a send by keys alone: Tab reaches the form, the arrows choose who is writing, Enter on Send sends, and focus moves to the result", async ({
  page,
}) => {
  const mock = await mockContact(page);
  const form = await openForm(page, "/contact");
  const radios = form.getByRole("radio");

  // From the top of the page, Tab until the form's first control has focus.
  let reached = false;
  for (let stop = 0; stop < 40 && !reached; stop += 1) {
    await page.keyboard.press("Tab");
    reached = await radios
      .first()
      .evaluate((radio) => radio === document.activeElement);
  }
  expect(reached, "Tab reached the form's first pill").toBe(true);
  await expectRing(radios.first(), "the first pill");

  // The pills are one group: one Tab stop, the arrows move and choose.
  await page.keyboard.press("ArrowRight");
  await expectRing(rolePill(page, "client"), "Client by the arrow");
  await expect(rolePill(page, "client")).toBeChecked();

  for (const name of ["name", "email", "message"] as const) {
    await page.keyboard.press("Tab");
    await expectRing(field(page, name), name);
    await page.keyboard.type(TYPED[name].replace("\n", " "));
  }

  // The stand-in check draws nothing, so Send comes next; Cloudflare's own
  // widget would be a stop between them.
  await page.keyboard.press("Tab");
  await expectRing(sendButton(page), "Send");
  await page.keyboard.press("Enter");

  const sent = page.locator(SENT);
  await expect(sent).toBeVisible();
  await expect(sent).toBeFocused();
  expect(mock.requests).toHaveLength(1);
  expect(payloadOf(mock.requests[0]?.body)).toMatchObject({
    role: "client",
    name: TYPED.name,
    email: TYPED.email,
    message: TYPED.message.replace("\n", " "),
  });

  // On from the result: Send another message, then the empty form's first pill.
  await page.keyboard.press("Tab");
  const again = sent.getByRole("button", {
    name: copy.sent.again,
    exact: true,
  });
  await expectRing(again, "Send another message");
  await page.keyboard.press("Enter");
  await expectRing(radios.first(), "the first pill of the empty form");
});

test("REQ-A11Y-02 REQ-FORM-04 focus moves to the first invalid field, each error is joined to its field, and focus moves to the result", async ({
  page,
}) => {
  const mock = await mockContact(page, { kind: "code", code: "send-failed" });
  const form = await openForm(page, "/contact");
  const group = form.getByRole("radiogroup", {
    name: copy.role.label,
    exact: true,
  });
  const send = sendButton(page);

  // Labels a visitor sees, the browser's own help for the two it can fill,
  // and 16 px text, so iOS does not zoom in on focus.
  for (const name of ["name", "email", "message"] as const) {
    const control = form.getByLabel(copy.fields[name].label, { exact: true });
    await expect(control).toHaveAttribute("name", name);
    expect(
      await control.evaluate((element) =>
        parseFloat(getComputedStyle(element).fontSize),
      ),
      `${name} text size`,
    ).toBeGreaterThanOrEqual(16);
  }
  await expect(field(page, "name")).toHaveAttribute("autocomplete", "name");
  await expect(field(page, "email")).toHaveAttribute("autocomplete", "email");
  await expect(group.getByRole("radio")).toHaveCount(copy.role.options.length);

  // Nothing typed: every field is marked with its own words, focus goes to
  // the first of them, and nothing is sent. No pill chosen is no error: the
  // message goes as Something else.
  await send.click();
  await expect(form).toHaveAttribute("data-contact-form", "invalid");
  await expect(group).toHaveAttribute("aria-invalid", "false");
  await expect(group).not.toHaveAttribute("aria-required", "true");
  for (const name of ["name", "email", "message"] as const) {
    await expect(field(page, name)).toHaveAttribute("aria-invalid", "true");
    await expect(field(page, name)).toHaveAccessibleDescription(
      copy.errors[name].required,
    );
    await expect(
      form.getByText(copy.errors[name].required, { exact: true }),
    ).toBeVisible();
  }
  await expect(field(page, "name")).toBeFocused();
  await expect(page.locator(FAILURE)).toHaveCount(0);

  // A changed field loses its mark; the others keep theirs, and focus goes
  // to the first one still marked.
  await field(page, "name").fill(TYPED.name);
  await expect(field(page, "name")).not.toHaveAttribute("aria-invalid", "true");
  await expect(field(page, "email")).toHaveAttribute("aria-invalid", "true");
  await send.click();
  await expect(field(page, "email")).toBeFocused();

  await field(page, "name").fill(TYPED.name);
  await field(page, "email").fill("robin@");
  await field(page, "message").fill(TYPED.message);
  await send.click();
  const email = field(page, "email");
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(copy.errors.email.invalid);
  await expect(field(page, "name")).toHaveAttribute("aria-invalid", "false");
  await expect(field(page, "message")).toHaveAttribute("aria-invalid", "false");
  await page.waitForTimeout(QUIET_MS);
  expect(mock.requests).toHaveLength(0);

  // A send that fails moves focus to its words; one that goes, to the result.
  await email.fill(TYPED.email);
  await send.click();
  await expect(
    page.locator('[data-contact-failure="send-failed"]'),
  ).toBeFocused();
  mock.reply({ kind: "ok" });
  await send.click();
  await expect(page.locator(SENT)).toBeFocused();
  expect(mock.requests).toHaveLength(2);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  for (const path of ["/", "/contact"]) {
    test(`REQ-CNT-01 REQ-FORM-04 with JavaScript off ${path} shows the address in the form's place, and no field that could not send`, async ({
      page,
    }) => {
      const hosts: string[] = [];
      page.on("request", (request) => {
        if (TURNSTILE_HOST.test(request.url())) hosts.push(request.url());
      });
      await page.goto(path);
      const form = contactForm(page);
      await expect(form).toHaveCount(1);

      // The security check needs script, so the address stands where the
      // fields would be. Read from the element: text matching leaves out
      // what a noscript element holds.
      const line = form.locator("noscript p");
      await expect(line).toBeVisible();
      expect((await line.innerText()).replace(/\s+/g, " ").trim()).toBe(
        copy.noScript,
      );
      await expect(
        form.getByRole("link", { name: site.email, exact: true }),
      ).toHaveAttribute("href", `mailto:${site.email}`);
      await expect(
        form.getByRole("link", { name: site.email, exact: true }),
      ).toBeVisible();

      await expect(form.locator(FIELDS)).toBeHidden();
      // No heading stands over fields that are not there.
      await expect(form.getByRole("heading")).toHaveCount(0);
      for (const role of ["textbox", "radio", "button"] as const) {
        await expect(form.getByRole(role)).toHaveCount(0);
      }
      await expect(form.getByText(copy.send.label)).toBeHidden();
      expect(hosts).toEqual([]);
    });
  }
});

// Cloudflare's own widget, at the two narrow widths a phone has. At 375 px the
// panel's thinner padding leaves 301 px, so the form takes the flexible strip;
// at 320 px it is under 300 px and takes the compact widget. Either way the box
// keeps that widget's room from the first paint.
for (const size of [
  { width: 375, height: 812 },
  { width: 320, height: 568 },
]) {
  test.describe(`at ${size.width} px, with Cloudflare's own widget`, () => {
    test.use({ viewport: size });

    for (const path of ["/contact", "/"]) {
      test(`REQ-PERF-03 REQ-A11Y-01 at ${size.width} px the form on ${path} has no sideways scroll, and nothing moves when the security check arrives in the box kept for it`, async ({
        page,
        isMobile,
      }, testInfo) => {
        test.skip(
          !isMobile,
          "A phone's width, checked with the phone's profile.",
        );
        test.setTimeout(ENGINE_TIMEOUT_MS + WIDGET_MS + 30_000);
        // Tier 3 on the home page, so the only thing arriving is the check.
        if (path === "/") await asTier3(page);

        await page.addInitScript(() => {
          const shifts: { at: number; value: number }[] = [];
          Object.defineProperty(window, "formShifts", { value: shifts });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const shift = entry as PerformanceEntry & {
                value: number;
                hadRecentInput: boolean;
              };
              if (!shift.hadRecentInput) {
                shifts.push({ at: shift.startTime, value: shift.value });
              }
            }
          }).observe({ type: "layout-shift", buffered: true });
        });

        // The script is held until the form has been measured without it.
        const held = Promise.withResolvers<void>();
        const asked = Promise.withResolvers<void>();
        await page.route(/\/turnstile\/v0\/api\.js/, async (route) => {
          asked.resolve();
          await held.promise;
          try {
            await route.continue();
          } catch {
            // The page closed while the script was held.
          }
        });

        await page.goto(path);
        const form = await formReady(page);
        if (path === "/") await waitForField(page);
        await page.evaluate(() => document.fonts.ready);
        const box = form.locator(WIDGET_BOX);
        await box.scrollIntoViewIfNeeded();
        await asked.promise;
        // Its block rises 18 px as it comes into view (REQ-MOT-05), so the
        // form is measured once that is over.
        await expect
          .poll(() =>
            form.evaluate((element) => {
              for (
                let at: Element | null = element;
                at !== null;
                at = at.parentElement
              ) {
                const { opacity, transform, translate } = getComputedStyle(at);
                const isMoved =
                  !["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(transform) ||
                  !["none", "0px"].includes(translate);
                if (isMoved || opacity !== "1") return "rising";
              }
              return "at rest";
            }),
          )
          .toBe("at rest");

        const measure = () =>
          page.evaluate(
            ({ formSelector, boxSelector }) => {
              const formElement = document.querySelector(formSelector);
              const boxElement = formElement?.querySelector(boxSelector);
              const send = formElement?.querySelector('button[type="submit"]');
              if (!formElement || !boxElement || !send) {
                throw new Error("The form is not whole");
              }
              const inPage = (element: Element) => {
                const rect = element.getBoundingClientRect();
                return {
                  top: Math.round((rect.top + window.scrollY) * 10) / 10,
                  left: Math.round(rect.left * 10) / 10,
                  width: Math.round(rect.width * 10) / 10,
                  height: Math.round(rect.height * 10) / 10,
                };
              };
              return {
                form: inPage(formElement),
                box: inPage(boxElement),
                send: inPage(send),
                pageHeight: document.documentElement.scrollHeight,
                sideways:
                  document.documentElement.scrollWidth -
                  document.documentElement.clientWidth,
                formWidth: formElement.clientWidth,
                at: performance.now(),
              };
            },
            {
              formSelector: 'form[aria-label="Contact form"]',
              boxSelector: WIDGET_BOX,
            },
          );

        const before = await measure();
        expect(before.sideways, "no sideways scroll").toBe(0);
        const wide = size.width >= 375;
        if (wide) {
          // The room kept for the flexible strip: the form's width by 65 px.
          expect(before.formWidth).toBeGreaterThanOrEqual(300);
          expect(before.box).toMatchObject({
            width: before.formWidth,
            height: 65,
          });
        } else {
          // The room kept for the compact widget: 150 by 140 px.
          expect(before.formWidth).toBeLessThan(300);
          expect(before.box).toMatchObject({ width: 150, height: 140 });
        }

        held.resolve();
        const frame = await realWidget(page);
        const element = await frame.frameElement();
        await expect
          .poll(async () => (await element.boundingBox())?.height ?? 0, {
            message: "the security check's frame has drawn",
            timeout: WIDGET_MS,
          })
          .toBeGreaterThan(0);
        await expect(box).toHaveAttribute(
          "data-size",
          wide ? "flexible" : "compact",
        );
        // Long enough for the widget to finish, and for a late move to land.
        await page.waitForTimeout(1_500);

        const after = await measure();
        const drawn = await element.boundingBox();
        if (drawn === null) throw new Error("The frame has no box");
        const shifts = await page.evaluate(
          (since) =>
            (
              window as unknown as {
                formShifts: { at: number; value: number }[];
              }
            ).formShifts.filter((shift) => shift.at >= since),
          before.at,
        );
        const line =
          `widget ${testInfo.project.name} ${path} ${size.width} px: form ${before.formWidth} px wide, ` +
          `box ${after.box.width} by ${after.box.height}, frame ${Math.round(drawn.width)} by ${Math.round(drawn.height)}, ` +
          `Send at ${before.send.top} then ${after.send.top}, ${shifts.length} shifts after the script, sideways ${after.sideways}`;
        console.log(line);
        testInfo.annotations.push({ type: "widget", description: line });

        // The widget fits the box kept for it, and nothing moved to let it in.
        expect(drawn.width, line).toBeLessThanOrEqual(after.box.width + 1);
        expect(drawn.height, line).toBeLessThanOrEqual(after.box.height + 1);
        expect(
          { form: after.form, box: after.box, send: after.send },
          line,
        ).toEqual({ form: before.form, box: before.box, send: before.send });
        expect(after.pageHeight, line).toBe(before.pageHeight);
        expect(shifts, line).toEqual([]);
        expect(after.sideways, line).toBe(0);
      });
    }
  });
}

test("REQ-FORM-05 the ripple line never shows on /contact, which has no field behind it", async ({
  page,
}) => {
  await mockContact(page);
  await openForm(page, "/contact");
  await fillForm(page);
  await sendButton(page).click();

  const sent = page.locator(SENT);
  await expect(sent).toContainText(copy.sent.title);
  await expect(sent).not.toContainText(copy.sent.ripple);
});

test("REQ-FORM-05 the ripple line never shows on tier 3, where the field is a still", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
  await asTier3(page);
  await mockContact(page);
  await openForm(page, "/");
  expect((await waitForField(page)).tier).toBe(3);
  await fillForm(page);
  await sendButton(page).click();

  const sent = page.locator(SENT);
  await expect(sent).toContainText(copy.sent.title);
  await expect(sent).not.toContainText(copy.sent.ripple);
});

test("REQ-FORM-05 REQ-A11Y-04 the ripple line never shows in calm mode, which holds the field still", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
  await asTier2(page);
  await withCalmKey(page);
  await mockContact(page);
  await openForm(page, "/");
  // Drawn and ready, so calm is the one thing that holds the ripple back.
  expect((await waitForField(page)).tier).toBe(2);
  await fillForm(page);
  await sendButton(page).click();

  const sent = page.locator(SENT);
  await expect(sent).toContainText(copy.sent.title);
  await expect(sent).not.toContainText(copy.sent.ripple);
});

test("REQ-FORM-05 REQ-FORM-04 on a live tier the home page's sent state says the field sent one ripple, and only after the server's ok", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
  await asTier2(page);
  const mock = await mockContact(page, { kind: "code", code: "send-failed" });
  const form = await openForm(page, "/");
  // The field has drawn: from here a ripple asked for is a ripple played.
  expect((await waitForField(page)).tier).toBe(2);
  await fillForm(page);

  // A failed send says nothing of a ripple.
  await sendButton(page).click();
  await expectFailure(page, "send-failed");
  await expect(form).not.toContainText(copy.sent.ripple);

  mock.reply({ kind: "ok" });
  await sendButton(page).click();
  const sent = page.locator(SENT);
  await expect(sent).toContainText(copy.sent.title);
  await expect(sent).toContainText(copy.sent.ripple);
});
