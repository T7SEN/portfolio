import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { contactFormCopy } from "@/content/contact-form";
import { site } from "@/content/site";
import { REPLAY_BLOCK_CLASS } from "@/lib/analytics/load-analytics";
import { CONTACT_LIMITS } from "@/lib/contact/contact-shape";
import type { RippleOutcome } from "@/lib/ripple";
import { skyMessage } from "@/lib/sky-message";

import { findPhysicalClasses } from "../../../scripts/class-scan-lib.mjs";

import { ContactForm, NOSCRIPT_STYLE } from "./contact-form";
import { AddressWords } from "./contact-result";
import { FORM_PANEL_PADDING } from "./form-panel";
import { readTurnstileSiteKey } from "./site-key";

// The security check as the form sees it: a box, and the three things the
// widget can tell the form. The widget itself has its own test.
const widget = vi.hoisted(() => ({
  mounted: 0,
  resets: [] as number[],
  onToken: (() => undefined) as (token: string | null) => void,
  onBlocked: (() => undefined) as (isEmpty: boolean) => void,
}));

vi.mock("./turnstile-widget", async () => {
  const { useEffect } = await import("react");
  return {
    TurnstileWidget(props: {
      siteKey: string;
      resets: number;
      onToken: (token: string | null) => void;
      onBlocked: (isEmpty: boolean) => void;
    }) {
      useEffect(() => {
        widget.mounted += 1;
        return () => {
          widget.mounted -= 1;
        };
      }, []);
      useEffect(() => {
        widget.resets.push(props.resets);
        widget.onToken = props.onToken;
        widget.onBlocked = props.onBlocked;
      });
      return <div data-testid="check" data-site-key={props.siteKey} />;
    },
  };
});

const ripple = vi.hoisted(() => ({
  request: vi.fn<() => RippleOutcome>(),
}));

vi.mock("@/lib/ripple", () => ({ requestRipple: ripple.request }));

const SITE_KEY = "site-key-stand-in";
const copy = contactFormCopy;

function answer(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function staticForm(siteKey: string | null = SITE_KEY) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<ContactForm siteKey={siteKey} />);
  return host;
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

let host: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  widget.mounted = 0;
  widget.resets = [];
  ripple.request.mockReset();
  ripple.request.mockReturnValue({ played: false, reason: "no-field" });
  fetchMock = vi.fn<typeof fetch>(async () => answer({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  skyMessage.reset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function mount(siteKey: string | null = SITE_KEY, withHeading = false) {
  act(() => {
    root.render(<ContactForm siteKey={siteKey} withHeading={withHeading} />);
  });
}

const field = (name: string) =>
  host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[name="${name}"]`,
  ) as HTMLInputElement | HTMLTextAreaElement;

const radio = (value: string) =>
  host.querySelector<HTMLInputElement>(
    `[name="role"][value="${value}"]`,
  ) as HTMLInputElement;

const sendButton = () =>
  host.querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  ) as HTMLButtonElement;

/** Types as a visitor does: the native value, then the event React hears. */
function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function fill() {
  act(() => radio("client").click());
  type(field("name"), "Sam");
  type(field("email"), "sam@example.com");
  type(field("message"), "A launch site, by March.");
}

async function pressSend() {
  await act(async () => {
    sendButton().click();
  });
}

async function giveToken(token: string | null = "token-from-the-check") {
  await act(async () => {
    widget.onToken(token);
  });
}

describe("ContactForm, the static HTML", () => {
  it("REQ-FORM-01 REQ-A11Y-02 is a form named Contact form, with a visible label on every field and the pills a named radio group", () => {
    const form = staticForm().querySelector("form");
    expect(form?.getAttribute("aria-label")).toBe(copy.name);
    expect(form?.hasAttribute("novalidate")).toBe(true);

    for (const name of ["name", "email", "message"] as const) {
      const input = form?.querySelector(`[name="${name}"]`);
      const label = form?.querySelector(`label[for="${input?.id}"]`);
      expect(label?.textContent).toBe(copy.fields[name].label);
      expect(classesOf(label)).not.toContain("sr-only");
      expect(input?.getAttribute("placeholder")).toBe(
        copy.fields[name].placeholder,
      );
      expect(input?.getAttribute("maxlength")).toBe(
        String(CONTACT_LIMITS[name]),
      );
      expect(input?.getAttribute("aria-invalid")).toBe("false");
      expect(input?.hasAttribute("aria-describedby")).toBe(false);
    }

    const group = form?.querySelector("fieldset");
    const legend = group?.querySelector("legend");
    expect(group?.getAttribute("role")).toBe("radiogroup");
    expect(group?.getAttribute("aria-labelledby")).toBe(legend?.id);
    expect(legend?.textContent).toBe(copy.role.label);
    const radios = [...(group?.querySelectorAll('input[type="radio"]') ?? [])];
    expect(radios.map((input) => input.getAttribute("value"))).toEqual(
      copy.role.options.map((option) => option.id),
    );
    expect(radios.map((input) => input.closest("label")?.textContent)).toEqual(
      copy.role.options.map((option) => option.label),
    );
    // No role is chosen for the visitor.
    expect(radios.some((input) => input.hasAttribute("checked"))).toBe(false);
  });

  it("REQ-A11Y-02 name and email carry their autocomplete, every input is 16 px, and every target is at least 44 px tall", () => {
    const form = staticForm().querySelector("form");
    const name = form?.querySelector('[name="name"]');
    const email = form?.querySelector('[name="email"]');
    const message = form?.querySelector('[name="message"]');

    expect(name?.getAttribute("autocomplete")).toBe("name");
    expect(email?.getAttribute("autocomplete")).toBe("email");
    expect(email?.getAttribute("type")).toBe("email");
    for (const input of [name, email, message]) {
      // 16 px, so iOS does not zoom the page on focus.
      expect(classesOf(input)).toContain("text-base");
    }
    expect(classesOf(name)).toContain("min-h-12");
    expect(classesOf(email)).toContain("min-h-12");
    expect(classesOf(message)).toContain("resize-y");
    // One segmented control: each segment a 44 px target that takes the
    // raised fill, the full text colour and a lavender ring when chosen.
    for (const segment of form?.querySelectorAll("fieldset label") ?? []) {
      expect(classesOf(segment)).toContain("min-h-11");
      expect(classesOf(segment)).toContain("has-checked:bg-raised");
      expect(classesOf(segment)).toContain("has-checked:text-text");
      expect(classesOf(segment.querySelector("input"))).toContain("sr-only");
    }
    expect(classesOf(form?.querySelector('button[type="submit"]'))).toContain(
      "min-h-13",
    );
  });

  it("REQ-FORM-01 with scripts off the address line takes the fields' place, and Send cannot be pressed before the island runs", () => {
    const form = staticForm().querySelector("form");
    const noscript = form?.querySelector("noscript");
    // jsdom runs no script here, so it parses the noscript's children.
    const fallback = document.createElement("div");
    fallback.innerHTML = noscript?.innerHTML ?? noscript?.textContent ?? "";
    if (fallback.querySelector("style") === null) {
      fallback.innerHTML = noscript?.textContent ?? "";
    }

    expect(fallback.querySelector("style")?.textContent).toBe(NOSCRIPT_STYLE);
    const [hidden = "", rule] = NOSCRIPT_STYLE.split(/(?=\{)/);
    expect(rule).toBe("{display:none}");
    expect(fallback.querySelector("p")?.textContent).toBe(copy.noScript);
    expect(fallback.querySelector("p a")?.getAttribute("href")).toBe(
      `mailto:${site.email}`,
    );

    // Everything a visitor could fill in or press is inside the hidden part.
    const fields = form?.querySelector("[data-contact-fields]");
    expect(fields?.matches(hidden)).toBe(true);
    const controls = "input, textarea, button";
    expect(fields?.querySelectorAll(controls)).toHaveLength(7);
    expect(form?.querySelectorAll(controls)).toHaveLength(7);
    expect(form?.querySelector('button[type="submit"]')).toHaveProperty(
      "disabled",
      true,
    );
    for (const status of form?.querySelectorAll('[role="status"]') ?? []) {
      expect(status.textContent).toBe("");
    }

    // The heading /contact puts over the fields goes with them.
    const headed = document.createElement("div");
    headed.innerHTML = renderToStaticMarkup(
      <ContactForm siteKey={SITE_KEY} withHeading />,
    );
    expect(headed.querySelector("h2")?.matches(hidden)).toBe(true);
  });

  it("REQ-I18N-01 uses logical classes only, and the small lines and the Send pill are the preview's", () => {
    const markup = staticForm();
    const classes = [...markup.querySelectorAll("[class]")]
      .map((node) => node.getAttribute("class") ?? "")
      .join(" ");
    expect(findPhysicalClasses(classes)).toEqual([]);

    expect(markup.textContent).toContain(copy.promise);
    expect(markup.textContent).toContain(copy.check);
    const send = markup.querySelector('button[type="submit"]');
    expect(send?.textContent).toBe(copy.send.label);
    expect(classesOf(send)).toEqual(
      expect.arrayContaining(["bg-glow", "text-void", "rounded-full"]),
    );
    expect(send?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});

describe("ContactForm with no site key", () => {
  it("REQ-FORM-04 shows the not-configured words and the address, never a dead Send", () => {
    for (const markup of [staticForm(null), (mount(null), host)]) {
      expect(
        markup.querySelectorAll("form, input, textarea, button"),
      ).toHaveLength(0);
      const group = markup.querySelector('[role="group"]');
      expect(group?.getAttribute("aria-label")).toBe(copy.name);
      expect(group?.textContent).toContain(
        copy.failures["not-configured"].text,
      );
      expect(group?.textContent).toContain(
        copy.failures["not-configured"].next,
      );
      expect(group?.querySelector("a")?.getAttribute("href")).toBe(
        `mailto:${site.email}`,
      );
    }
    expect(widget.mounted).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("REQ-FORM-01 the site key is read from the build's public name, and an empty one is none", () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect(readTurnstileSiteKey()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "  ");
    expect(readTurnstileSiteKey()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", ` ${SITE_KEY} `);
    expect(readTurnstileSiteKey()).toBe(SITE_KEY);

    // With no key handed to it, the form reads the build's own.
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key-of-the-build");
    act(() => root.render(<ContactForm />));
    expect(
      host
        .querySelector('[data-testid="check"]')
        ?.getAttribute("data-site-key"),
    ).toBe("site-key-of-the-build");
  });
});

describe("ContactForm, once the island runs", () => {
  it("REQ-FORM-01 Send can be pressed after hydration, and the check's widget is on the page", () => {
    mount();
    expect(sendButton().disabled).toBe(false);
    expect(widget.mounted).toBe(1);
    expect(host.querySelector("form")?.getAttribute("data-contact-form")).toBe(
      "idle",
    );
  });

  it("REQ-FORM-01 on /contact the panel is headed Send a message; the home chapter's form has no heading of its own", () => {
    mount(SITE_KEY, true);
    const heading = host.querySelector("h2");
    expect(heading?.textContent).toBe(copy.heading);
    expect(copy.heading).toBe("Send a message");
    act(() => root.render(<ContactForm siteKey={SITE_KEY} />));
    expect(host.querySelector("h2")).toBeNull();
  });

  it("REQ-FORM-02 the form's panel is 4 px thinner each side below 400 px, so the check's wide strip fits from 375 px", () => {
    expect(FORM_PANEL_PADDING.split(" ")).toEqual([
      "p-5",
      "min-[25rem]:p-6",
      "sm:p-8",
    ]);
    // At 375 px the page's 16 px gutters, 20 px of padding and 1 px borders
    // leave 301 px, and the flexible widget needs 300; contact.spec.ts
    // measures the strip itself.
  });

  it("REQ-A11Y-02 errors are text in the danger token, joined to their fields, with focus on the first invalid field", async () => {
    mount();
    type(field("email"), "sam@example");
    await giveToken();
    await pressSend();

    expect(fetchMock).not.toHaveBeenCalled();
    // No pill chosen is no error: it is sent as Something else.
    const group = host.querySelector("fieldset");
    expect(group?.getAttribute("aria-invalid")).toBe("false");
    const expected = {
      name: copy.errors.name.required,
      email: copy.errors.email.invalid,
      message: copy.errors.message.required,
    };
    for (const [name, words] of Object.entries(expected)) {
      const input = field(name);
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(classesOf(input)).toContain("aria-invalid:border-danger");
      const error = document.getElementById(
        input.getAttribute("aria-describedby") ?? "",
      );
      expect(error?.textContent).toBe(words);
      expect(classesOf(error)).toContain("text-danger");
    }
    // The name comes first of the marked fields, so focus lands there.
    expect(document.activeElement).toBe(field("name"));

    // A corrected field loses its mark; the next press lands on the next one.
    type(field("name"), "Sam");
    expect(field("name").getAttribute("aria-invalid")).not.toBe("true");
    await pressSend();
    expect(document.activeElement).toBe(field("email"));
  });

  it("REQ-FORM-04 a press of Send shows nothing as sent until the server's ok, and a failed send never does", async () => {
    let respond: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    );
    const send = vi.spyOn(skyMessage, "send");
    mount();
    fill();
    await giveToken();
    await pressSend();

    // The request is out. Send says so, and nothing celebrates.
    expect(sendButton().textContent).toBe(copy.send.pending);
    expect(sendButton().getAttribute("aria-disabled")).toBe("true");
    expect(host.querySelector("[data-contact-sent]")).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(ripple.request).not.toHaveBeenCalled();
    // A second press while it is out sends nothing more.
    await pressSend();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      respond(answer({ ok: false, code: "send-failed" }, 502));
    });
    expect(host.querySelector("[data-contact-sent]")).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(ripple.request).not.toHaveBeenCalled();
    expect(skyMessage.getSnapshot().sentAt).toBeNull();

    const failure = host.querySelector('[data-contact-failure="send-failed"]');
    expect(failure?.closest('[role="status"]')).not.toBeNull();
    expect(failure?.querySelector("p")?.textContent).toBe(
      copy.failures["send-failed"].text,
    );
    expect(classesOf(failure?.querySelector("p"))).toContain("text-danger");
    expect(failure?.textContent).toContain(copy.failures["send-failed"].next);
    expect(failure?.querySelector("a")?.getAttribute("href")).toBe(
      `mailto:${site.email}`,
    );
    expect(document.activeElement).toBe(failure);
    // The typed text is still there, and Send can be pressed again.
    expect(field("name").value).toBe("Sam");
    expect(field("message").value).toBe("A launch site, by March.");
    expect(radio("client").checked).toBe(true);
    expect(sendButton().textContent).toBe(copy.send.label);
  });

  it("REQ-FORM-02 the check starts again after every server answer", async () => {
    fetchMock.mockImplementation(async () =>
      answer({ ok: false, code: "check-failed" }, 403),
    );
    mount();
    fill();
    await giveToken();
    await pressSend();
    expect(widget.resets.at(-1)).toBe(1);

    await giveToken();
    await pressSend();
    expect(widget.resets.at(-1)).toBe(2);
    expect(
      host.querySelector('[data-contact-failure="check-failed"]'),
    ).not.toBeNull();
  });

  it("REQ-PRIV-03 the sent state replaces the fields, takes focus, is in a status region and is kept out of replays", async () => {
    mount();
    fill();
    await giveToken();
    await pressSend();

    const sent = host.querySelector("[data-contact-sent]");
    expect(host.querySelector("[data-contact-fields]")).toBeNull();
    expect(host.querySelectorAll("input, textarea")).toHaveLength(0);
    expect(widget.mounted).toBe(0);
    expect(sent?.closest('[role="status"]')).not.toBeNull();
    expect(document.activeElement).toBe(sent);
    expect(sent?.textContent).toContain(copy.sent.title);
    expect(sent?.textContent).toContain(
      copy.sent.thanks("Sam", "sam@example.com"),
    );

    // The block repeats the name and the address as text, which replays do
    // not mask, so the class that blocks it is on the block itself.
    expect(REPLAY_BLOCK_CLASS).toBe("ph-no-capture");
    expect(classesOf(sent)).toContain(REPLAY_BLOCK_CLASS);
    // Nowhere outside a blocked element is the typed text repeated.
    const outside = host.cloneNode(true) as HTMLElement;
    outside.querySelector(`.${REPLAY_BLOCK_CLASS}`)?.remove();
    expect(outside.textContent).not.toMatch(/Sam|sam@example\.com|launch/);
  });

  it("REQ-FORM-05 the ripple line shows only when the ripple ran", async () => {
    mount();
    fill();
    await giveToken();
    await pressSend();
    expect(ripple.request).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain(copy.sent.ripple);

    act(() => root.unmount());
    root = createRoot(host);
    ripple.request.mockReturnValue({ played: true });
    mount();
    fill();
    await giveToken();
    await pressSend();
    expect(host.querySelector("[data-contact-sent]")?.textContent).toContain(
      copy.sent.ripple,
    );
  });

  it("REQ-FORM-04 on the server's ok the sky is told of the send, then the ripple is asked for", async () => {
    const send = vi.spyOn(skyMessage, "send");
    mount();
    fill();
    expect(skyMessage.getSnapshot().words).toBe(6);
    await giveToken();
    await pressSend();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.invocationCallOrder[0]).toBeLessThan(
      ripple.request.mock.invocationCallOrder[0] ?? 0,
    );
    expect(skyMessage.getSnapshot().sentAt).not.toBeNull();
  });

  it("REQ-FORM-04 Send another message brings the empty form back, with focus on its first field", async () => {
    mount();
    fill();
    await giveToken();
    await pressSend();
    const again = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === copy.sent.again,
    );
    await act(async () => {
      again?.click();
    });

    expect(host.querySelector("[data-contact-sent]")).toBeNull();
    expect(field("name").value).toBe("");
    expect(field("email").value).toBe("");
    expect(field("message").value).toBe("");
    expect(host.querySelector('[name="role"]:checked')).toBeNull();
    expect(document.activeElement).toBe(radio("recruiter"));
    expect(skyMessage.getSnapshot()).toEqual({
      words: 0,
      letters: 0,
      sentAt: null,
    });
    expect(widget.mounted).toBe(1);
  });

  it("REQ-FORM-04 a dropped connection is the unknown state, with the address and the text kept", async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    mount();
    fill();
    await giveToken();
    await pressSend();

    const failure = host.querySelector('[data-contact-failure="unknown"]');
    expect(failure?.textContent).toContain(copy.failures.unknown.text);
    expect(failure?.querySelector("a")?.getAttribute("href")).toBe(
      `mailto:${site.email}`,
    );
    expect(document.activeElement).toBe(failure);
    expect(field("message").value).toBe("A launch site, by March.");
    expect(host.querySelector("[data-contact-sent]")).toBeNull();
  });

  it("REQ-FORM-04 a check that did not load is the widget-blocked state with the address, before any press", async () => {
    mount();
    // The region is there before the words, so they are said (4.1.3).
    const region = host.querySelector('[data-contact-status="check"]');
    expect(region?.getAttribute("role")).toBe("status");
    await act(async () => {
      widget.onBlocked(true);
    });

    const failure = host.querySelector(
      '[data-contact-failure="widget-blocked"]',
    );
    expect(region?.contains(failure)).toBe(true);
    expect(failure?.textContent).toContain(
      copy.failures["widget-blocked"].text,
    );
    expect(failure?.querySelector("a")?.getAttribute("href")).toBe(
      `mailto:${site.email}`,
    );
    // Said in the status region; focus is not taken from the visitor.
    expect(document.activeElement).not.toBe(failure);

    fill();
    await pressSend();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      host.querySelector('[data-contact-failure="widget-blocked"]'),
    );
  });

  it("REQ-PERF-03 REQ-FORM-04 the words of a check that did not load take its empty box, by the same room; a check that failed on screen keeps its box, with the words above", async () => {
    mount();
    const box = () =>
      host.querySelector('[data-testid="check"]')?.closest("[hidden]");
    const failures = () => [
      ...host.querySelectorAll('[data-contact-failure="widget-blocked"]'),
    ];
    expect(box()).toBeNull();
    await act(async () => widget.onBlocked(true));
    expect(box()).not.toBeNull();
    expect(failures()).toHaveLength(1);
    expect(classesOf(failures()[0])).toEqual(
      expect.arrayContaining(["min-h-[140px]", "@min-[300px]:min-h-[65px]"]),
    );

    // The check came back after all: its box shows again, with no words.
    await act(async () => widget.onToken("token"));
    expect(box()).toBeNull();
    expect(failures()).toHaveLength(0);

    await act(async () => widget.onBlocked(false));
    expect(box()).toBeNull();
    expect(failures()).toHaveLength(1);
    expect(failures()[0]?.closest('[data-contact-status="check"]')).toBeNull();
  });

  it("REQ-FORM-01 text the browser holds before the island runs is read in, not overwritten", async () => {
    // The static HTML first, typed into, then hydrated over.
    const { hydrateRoot } = await import("react-dom/client");
    act(() => root.unmount());
    host.innerHTML = renderToStaticMarkup(<ContactForm siteKey={SITE_KEY} />);
    field("name").value = "Sam";
    field("message").value = "Typed before the script ran";
    await act(async () => {
      root = hydrateRoot(host, <ContactForm siteKey={SITE_KEY} />);
    });

    expect(field("name").value).toBe("Sam");
    expect(field("message").value).toBe("Typed before the script ran");
    expect(skyMessage.getSnapshot().words).toBe(6);
  });

  it("REQ-FORM-04 leaving the page ends the request under way", async () => {
    let signal: AbortSignal | null | undefined;
    fetchMock.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init?.signal;
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    mount();
    fill();
    await giveToken();
    await pressSend();
    expect(signal?.aborted).toBe(false);

    await act(async () => {
      root.unmount();
    });
    expect(signal?.aborted).toBe(true);
    expect(skyMessage.getSnapshot()).toEqual({
      words: 0,
      letters: 0,
      sentAt: null,
    });
    root = createRoot(host);
  });
});

describe("AddressWords", () => {
  it("REQ-MOT-04 the public address is a mail link that draws the glow line over its underline", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <AddressWords words={`Write to ${site.email} instead.`} />,
    );
    const link = host.querySelector("a");
    expect(link?.getAttribute("href")).toBe(`mailto:${site.email}`);
    expect(link?.className).toContain("group/link");
    expect(link?.className).not.toMatch(/(^|\s)underline(\s|$)/);
    expect(
      link?.querySelector('[data-part="link-words"]')?.className,
    ).toContain("[--line-rest:100%]");
    expect(link?.querySelector('[data-part="link-line"]')?.className).toContain(
      "group-hover/link:[--line-draw:100%]",
    );
    expect(host.textContent).toBe(`Write to ${site.email} instead.`);
  });
});
