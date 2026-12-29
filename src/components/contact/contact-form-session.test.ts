import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseContact } from "@/lib/contact/contact-shape";
import type { RippleOutcome } from "@/lib/ripple";

import {
  CHECK_WAIT_MS,
  DEFAULT_ROLE,
  CONTACT_ENDPOINT,
  createContactFormSession,
  SEND_LIMIT_MS,
  type ContactFormSessionOptions,
} from "./contact-form-session";

const TOKEN = "token-from-the-check";

function answer(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type Fetch = typeof globalThis.fetch;
type FetchMock = ReturnType<typeof vi.fn<Fetch>>;

/** A fetch that never answers, and rejects as the browser does on abort. */
function hangingFetch(): FetchMock {
  return vi.fn<Fetch>(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      }),
  );
}

function setup(options: ContactFormSessionOptions & { fetch: FetchMock }) {
  const sky = { setText: vi.fn(), send: vi.fn(), reset: vi.fn() };
  const ripple = vi.fn<() => RippleOutcome>(() => ({ played: true }));
  let ids = 0;
  const makeId = vi.fn(() => {
    ids += 1;
    return `00000000-0000-4000-8000-${String(ids).padStart(12, "0")}`;
  });
  const session = createContactFormSession({
    sky,
    ripple,
    makeId,
    isOnline: () => true,
    ...options,
  });
  return { session, sky, ripple, makeId, fetch: options.fetch };
}

function fill(session: ReturnType<typeof setup>["session"]) {
  session.setValue("role", "client");
  session.setValue("name", "Sam");
  session.setValue("email", "sam@example.com");
  session.setValue("message", "A launch site, by March.");
}

function bodyOf(fetch: FetchMock, call = 0): Record<string, unknown> {
  const init = fetch.mock.calls[call]?.[1];
  return JSON.parse(String(init?.body)) as Record<string, unknown>;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the contact form's session", () => {
  it("REQ-FORM-06 the form's own payload passes the handler's parser, sent as JSON to the one endpoint", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    await session.submit();

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(CONTACT_ENDPOINT);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "content-type": "application/json" });
    const body = bodyOf(fetch);
    expect(Object.keys(body).sort()).toEqual(
      ["email", "id", "message", "name", "role", "token"].sort(),
    );
    expect(parseContact(body)).toEqual({ ok: true, value: body });
  });

  it("REQ-FORM-04 the sky and the ripple wait for the server's ok", async () => {
    let respond: (response: Response) => void = () => undefined;
    const fetch = vi.fn<Fetch>(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    );
    const { session, sky, ripple } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    const sending = session.submit();
    await vi.advanceTimersByTimeAsync(0);

    // Send was pressed and the request is out: nothing celebrates yet.
    expect(session.getSnapshot().status).toEqual({ kind: "pending" });
    expect(sky.send).not.toHaveBeenCalled();
    expect(ripple).not.toHaveBeenCalled();

    respond(answer({ ok: true }));
    await sending;
    expect(sky.send).toHaveBeenCalledTimes(1);
    expect(ripple).toHaveBeenCalledTimes(1);
    expect(sky.send.mock.invocationCallOrder[0]).toBeLessThan(
      ripple.mock.invocationCallOrder[0] ?? 0,
    );
    expect(session.getSnapshot().status).toEqual({
      kind: "sent",
      name: "Sam",
      email: "sam@example.com",
      rippled: true,
    });
  });

  it.each([
    ["check-failed", 403],
    ["check-expired", 403],
    ["check-unavailable", 503],
    ["not-configured", 503],
    ["rate-limited", 429],
    ["quota-day", 503],
    ["quota-month", 503],
    ["send-failed", 502],
    ["send-unknown", 504],
    ["too-large", 413],
    ["wrong-type", 415],
  ] as const)(
    "REQ-FORM-04 the server's %s is its own failed state, with no sky, no ripple and the text kept",
    async (code, status) => {
      const fetch = vi.fn<Fetch>(async () =>
        answer({ ok: false, code }, status),
      );
      const { session, sky, ripple } = setup({ fetch });
      fill(session);
      session.setToken(TOKEN);
      await session.submit();

      const snapshot = session.getSnapshot();
      expect(snapshot.status).toEqual({ kind: "failed", code });
      expect(snapshot.values).toEqual({
        role: "client",
        name: "Sam",
        email: "sam@example.com",
        message: "A launch site, by March.",
      });
      expect(sky.send).not.toHaveBeenCalled();
      expect(ripple).not.toHaveBeenCalled();
      // A token is single use: the check starts again after the answer.
      expect(snapshot.widgetResets).toBe(1);
    },
  );

  it("REQ-FORM-04 an ok body under a status that is not 200, or a body the handler never writes, is not a send", async () => {
    for (const response of [
      () => answer({ ok: true }, 502),
      () => new Response("<html>Bad gateway</html>", { status: 502 }),
      () => answer({ ok: false, code: "made-up" }, 400),
    ]) {
      const fetch = vi.fn<Fetch>(async () => response());
      const { session, sky, ripple } = setup({ fetch });
      fill(session);
      session.setToken(TOKEN);
      await session.submit();

      expect(session.getSnapshot().status).toEqual({ kind: "unknown" });
      expect(sky.send).not.toHaveBeenCalled();
      expect(ripple).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["words", () => new Response("Too Many Requests", { status: 429 })],
    ["another shape", () => answer({ error: { code: "429" } }, 429)],
  ])(
    "REQ-FORM-04 REQ-FORM-06 the host's own 429, with %s in place of the handler's codes, says too many messages arrived and that nothing was sent",
    async (_name, response) => {
      const fetch = vi.fn<Fetch>(async () => response());
      const { session, sky, ripple } = setup({ fetch });
      fill(session);
      session.setToken(TOKEN);
      await session.submit();

      expect(session.getSnapshot().status).toEqual({
        kind: "failed",
        code: "rate-limited",
      });
      expect(session.getSnapshot().values.message).not.toBe("");
      expect(sky.send).not.toHaveBeenCalled();
      expect(ripple).not.toHaveBeenCalled();
    },
  );

  it("REQ-FORM-06 a press the host's 429 stops keeps the id of a send whose outcome is unknown", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetch.mockResolvedValueOnce(
      new Response("Too Many Requests", { status: 429 }),
    );
    const { session } = setup({ fetch });
    fill(session);
    for (const kind of ["unknown", "failed", "sent"]) {
      session.setToken(TOKEN);
      await session.submit();
      expect(session.getSnapshot().status.kind).toBe(kind);
    }

    expect(bodyOf(fetch, 2).id).toBe(bodyOf(fetch, 0).id);
  });

  it("REQ-FORM-05 the sent state says a ripple ran only when one did", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({
      fetch,
      ripple: () => ({ played: false, reason: "no-field" }),
    });
    fill(session);
    session.setToken(TOKEN);
    await session.submit();

    expect(session.getSnapshot().status).toMatchObject({
      kind: "sent",
      rippled: false,
    });
  });

  it("REQ-FORM-06 the fields are checked by the handler's own rules before anything is sent", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    session.setValue("name", "Sam\nBcc: someone@example.com");
    session.setValue("email", "sam@example, other@example.com");
    session.setToken(TOKEN);
    await session.submit();

    // No pill chosen is no error: it is sent as Something else.
    expect(session.getSnapshot().status).toEqual({
      kind: "invalid",
      fields: {
        name: "invalid",
        email: "invalid",
        message: "required",
      },
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(session.getSnapshot().settled).toBe(1);
  });

  it("REQ-FORM-01 no pill chosen sends the message as Something else; a chosen pill is sent as chosen", async () => {
    expect(DEFAULT_ROLE).toBe("other");
    for (const [chosen, sent] of [
      ["", "other"],
      ["recruiter", "recruiter"],
    ] as const) {
      const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
      const { session } = setup({ fetch });
      fill(session);
      session.setValue("role", chosen);
      session.setToken(TOKEN);
      await session.submit();
      const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)) as {
        role: string;
      };
      expect(body.role, chosen).toBe(sent);
      expect(session.getSnapshot().status.kind).toBe("sent");
    }
  });

  it("REQ-FORM-04 a changed field loses its mark, the others keep theirs", async () => {
    const { session } = setup({ fetch: vi.fn<Fetch>() });
    session.setToken(TOKEN);
    await session.submit();
    session.setValue("name", "Sam");

    expect(session.getSnapshot().status).toEqual({
      kind: "invalid",
      fields: { email: "required", message: "required" },
    });
    session.setValue("email", "sam@example.com");
    session.setValue("message", "Hello");
    expect(session.getSnapshot().status).toEqual({ kind: "idle" });
  });

  it("REQ-FORM-04 the server's field codes mark the fields; a refusal with no visible field is the general invalid state", async () => {
    const marked = setup({
      fetch: vi.fn<Fetch>(async () =>
        answer(
          { ok: false, code: "invalid", fields: { email: "invalid" } },
          400,
        ),
      ),
    });
    fill(marked.session);
    marked.session.setToken(TOKEN);
    await marked.session.submit();
    expect(marked.session.getSnapshot().status).toEqual({
      kind: "invalid",
      fields: { email: "invalid" },
    });

    const general = setup({
      fetch: vi.fn<Fetch>(async () =>
        answer(
          { ok: false, code: "invalid", fields: { token: "invalid" } },
          400,
        ),
      ),
    });
    fill(general.session);
    general.session.setToken(TOKEN);
    await general.session.submit();
    expect(general.session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "invalid",
    });
  });

  it("REQ-FORM-04 no answer within the time limit is the unknown state: the request is ended and the text stays", async () => {
    const fetch = hangingFetch();
    const { session, sky, ripple } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    const sending = session.submit();
    await vi.advanceTimersByTimeAsync(SEND_LIMIT_MS - 1);
    expect(session.getSnapshot().status).toEqual({ kind: "pending" });

    await vi.advanceTimersByTimeAsync(1);
    await sending;
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(session.getSnapshot().status).toEqual({ kind: "unknown" });
    expect(session.getSnapshot().values.message).toBe(
      "A launch site, by March.",
    );
    expect(sky.send).not.toHaveBeenCalled();
    expect(ripple).not.toHaveBeenCalled();
  });

  it("REQ-FORM-04 a dropped connection after the request left is unknown, even with the device offline by then, and the id is kept", async () => {
    const dropped = setup({
      fetch: vi.fn<Fetch>(async () => {
        throw new TypeError("Failed to fetch");
      }),
    });
    fill(dropped.session);
    dropped.session.setToken(TOKEN);
    await dropped.session.submit();
    expect(dropped.session.getSnapshot().status).toEqual({ kind: "unknown" });

    // The server may have had it before the device dropped: never "the
    // request never left", and the same text keeps its id.
    let online = true;
    const cut = setup({
      fetch: vi.fn<Fetch>(async () => {
        online = false;
        throw new TypeError("Failed to fetch");
      }),
      isOnline: () => online,
    });
    fill(cut.session);
    cut.session.setToken(TOKEN);
    await cut.session.submit();
    expect(cut.session.getSnapshot().status).toEqual({ kind: "unknown" });
    online = true;
    cut.session.setToken(TOKEN);
    await cut.session.submit();
    expect(bodyOf(cut.fetch, 1).id).toBe(bodyOf(cut.fetch, 0).id);
  });

  it("REQ-FORM-04 a press that throws inside the form still ends in the unknown state, never a dead button", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    // A listener that throws as the press starts: the session's own code
    // never throws, so this stands in for anything unforeseen.
    let calls = 0;
    session.subscribe(() => {
      calls += 1;
      if (calls === 1) throw new Error("unforeseen");
    });
    await session.submit();
    expect(session.getSnapshot().status).toEqual({ kind: "unknown" });

    // The press is over: the next one runs.
    session.setToken(TOKEN);
    await session.submit();
    expect(session.getSnapshot().status.kind).toBe("sent");
  });

  it.each(["sky", "ripple"])(
    "REQ-FORM-04 a %s that throws never hides a sent message",
    async (thrower) => {
      const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
      const { session, sky, ripple } = setup({ fetch });
      const fail = () => {
        throw new Error("no field");
      };
      if (thrower === "sky") sky.send.mockImplementation(fail);
      else ripple.mockImplementation(fail);
      fill(session);
      session.setToken(TOKEN);
      await session.submit();
      expect(session.getSnapshot().status).toMatchObject({
        kind: "sent",
        rippled: false,
      });
    },
  );

  it.each([
    ["offline", null],
    ["check-expired", 403],
    ["check-unavailable", 503],
  ])(
    "REQ-FORM-06 a press that ends as %s, before the mail service is asked, keeps the id of a send whose outcome is unknown",
    async (code, status) => {
      let isOnline = true;
      const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
      fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { session } = setup({ fetch, isOnline: () => isOnline });
      fill(session);
      session.setToken(TOKEN);
      await session.submit();
      expect(session.getSnapshot().status).toEqual({ kind: "unknown" });

      if (status === null) isOnline = false;
      else fetch.mockResolvedValueOnce(answer({ ok: false, code }, status));
      session.setToken(TOKEN);
      await session.submit();
      expect(session.getSnapshot().status).toEqual({ kind: "failed", code });

      isOnline = true;
      session.setToken(TOKEN);
      await session.submit();
      expect(session.getSnapshot().status.kind).toBe("sent");
      expect(bodyOf(fetch, fetch.mock.calls.length - 1).id).toBe(
        bodyOf(fetch, 0).id,
      );
    },
  );

  it("REQ-FORM-06 a message changed while Send waits for the check goes out as a new submission, never under the id kept for the text before", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { session } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    await session.submit();
    expect(session.getSnapshot().status).toEqual({ kind: "unknown" });

    // The same text at the press, and another by the time the token comes.
    const sending = session.submit();
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getSnapshot().status).toEqual({ kind: "pending" });
    session.setValue("message", "A launch site, by April.");
    session.setToken(TOKEN);
    await sending;

    expect(bodyOf(fetch, 1).message).toBe("A launch site, by April.");
    expect(bodyOf(fetch, 1).id).not.toBe(bodyOf(fetch, 0).id);
  });

  it("REQ-FORM-04 offline before the press: nothing is sent and the check's token is kept", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch, isOnline: () => false });
    fill(session);
    session.setToken(TOKEN);
    await session.submit();

    expect(fetch).not.toHaveBeenCalled();
    expect(session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "offline",
    });
    expect(session.getSnapshot().widgetResets).toBe(0);
  });

  it("REQ-FORM-04 Send cannot be pressed twice: a second press while one is out sends nothing", async () => {
    const fetch = hangingFetch();
    const { session } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    const first = session.submit();
    await vi.advanceTimersByTimeAsync(0);
    await session.submit();
    await session.submit();
    expect(fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SEND_LIMIT_MS);
    await first;
  });

  it("REQ-FORM-06 one id a submission: kept for the same message after an unknown outcome or an unconfirmed mail, new after any other or a change", async () => {
    const answers: (() => Promise<Response>)[] = [
      async () => {
        throw new TypeError("Failed to fetch");
      },
      async () => answer({ ok: false, code: "send-unknown" }, 504),
      async () => answer({ ok: false, code: "send-failed" }, 502),
      async () => {
        throw new TypeError("Failed to fetch");
      },
      async () => answer({ ok: true }),
    ];
    const fetch = vi.fn<Fetch>(() => {
      const next = answers.shift();
      if (next === undefined) throw new Error("No answer left.");
      return next();
    });
    const { session } = setup({ fetch });
    fill(session);

    // Unknown, then the same message again: the same id.
    session.setToken(TOKEN);
    await session.submit();
    session.setToken(TOKEN);
    await session.submit();
    expect(bodyOf(fetch, 1).id).toBe(bodyOf(fetch, 0).id);

    // The mail service did not confirm it, so the mail may have left: the
    // same id again, so Resend's idempotency key cannot send it twice.
    session.setToken(TOKEN);
    await session.submit();
    expect(bodyOf(fetch, 2).id).toBe(bodyOf(fetch, 1).id);

    // That one was refused with an answer, so the next press is a new
    // submission.
    session.setToken(TOKEN);
    await session.submit();
    expect(bodyOf(fetch, 3).id).not.toBe(bodyOf(fetch, 2).id);

    // Unknown again, but the message changed: a new submission.
    session.setValue("message", "A launch site, by April.");
    session.setToken(TOKEN);
    await session.submit();
    expect(bodyOf(fetch, 4).id).not.toBe(bodyOf(fetch, 3).id);
  });

  it("REQ-FORM-02 a press with no token waits for the check, then sends with the token that arrives", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    fill(session);
    const sending = session.submit();
    await vi.advanceTimersByTimeAsync(CHECK_WAIT_MS - 1);
    expect(session.getSnapshot().status).toEqual({ kind: "pending" });
    expect(fetch).not.toHaveBeenCalled();

    session.setToken(TOKEN);
    await sending;
    expect(bodyOf(fetch).token).toBe(TOKEN);
    expect(session.getSnapshot().status.kind).toBe("sent");
  });

  it("REQ-FORM-02 an expired token is cleared before Send, which asks for the check again and sends nothing", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    session.setToken(null);
    const sending = session.submit();
    await vi.advanceTimersByTimeAsync(CHECK_WAIT_MS);
    await sending;

    expect(fetch).not.toHaveBeenCalled();
    expect(session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "check-pending",
    });
  });

  it("REQ-FORM-04 Send pressed before the check has handed over a token waits 1.5 s at most, then asks for the check, the text kept", async () => {
    expect(CHECK_WAIT_MS).toBe(1_500);
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    fill(session);
    const sending = session.submit();
    expect(session.getSnapshot().status).toEqual({ kind: "pending" });
    await vi.advanceTimersByTimeAsync(CHECK_WAIT_MS);
    await sending;
    expect(session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "check-pending",
    });
    expect(session.getSnapshot().values.message).not.toBe("");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("REQ-FORM-04 a blocked check is its own state, said before any press and on a press, and cleared when a token arrives", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session } = setup({ fetch });
    session.setWidgetBlocked();
    expect(session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "widget-blocked",
    });

    fill(session);
    await session.submit();
    expect(fetch).not.toHaveBeenCalled();
    expect(session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "widget-blocked",
    });
    expect(session.getSnapshot().settled).toBe(1);

    session.setToken(TOKEN);
    expect(session.getSnapshot().status).toEqual({ kind: "idle" });

    // Blocked while a press waits for the check: the wait ends there.
    session.setToken(null);
    const waiting = session.submit();
    await vi.advanceTimersByTimeAsync(0);
    session.setWidgetBlocked();
    await waiting;
    expect(session.getSnapshot().status).toEqual({
      kind: "failed",
      code: "widget-blocked",
    });
  });

  it("REQ-SCR-08 typing tells the sky the name and the message, and nothing else", () => {
    const { session, sky } = setup({ fetch: vi.fn<Fetch>() });
    session.setValue("name", "Sam");
    session.setValue("email", "sam@example.com");
    session.setValue("message", "A launch");

    expect(sky.setText).toHaveBeenLastCalledWith("Sam A launch");
    for (const [text] of sky.setText.mock.calls) {
      expect(text).not.toContain("sam@example.com");
    }
  });

  it("REQ-FORM-04 Send another message brings the empty form back and clears the sky", async () => {
    const fetch = vi.fn<Fetch>(async () => answer({ ok: true }));
    const { session, sky } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    await session.submit();
    // A press on a sent form sends nothing more.
    await session.submit();
    expect(fetch).toHaveBeenCalledTimes(1);

    session.again();
    expect(session.getSnapshot().status).toEqual({ kind: "idle" });
    expect(session.getSnapshot().values).toEqual({
      role: "",
      name: "",
      email: "",
      message: "",
    });
    expect(sky.reset).toHaveBeenCalledTimes(1);
  });

  it("REQ-FORM-04 stop ends the request under way and never reports a send", async () => {
    const fetch = hangingFetch();
    const { session, sky, ripple } = setup({ fetch });
    fill(session);
    session.setToken(TOKEN);
    const sending = session.submit();
    await vi.advanceTimersByTimeAsync(0);

    session.stop();
    await sending;
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(session.getSnapshot().status).toEqual({ kind: "unknown" });
    expect(sky.send).not.toHaveBeenCalled();
    expect(ripple).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    // Safe to call twice, and a wait for the check ends with nothing sent.
    session.stop();
    const waiting = setup({ fetch: vi.fn<Fetch>() });
    fill(waiting.session);
    const press = waiting.session.submit();
    await vi.advanceTimersByTimeAsync(0);
    waiting.session.stop();
    await press;
    expect(waiting.session.getSnapshot().status).toEqual({ kind: "idle" });
    expect(waiting.fetch).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
