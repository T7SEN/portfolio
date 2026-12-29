import {
  CONTACT_ROLES,
  CONTACT_STATUS,
  parseContact,
  readAnswer,
  type ContactAnswer,
  type ContactCode,
  type ContactFieldErrors,
  type ContactRole,
  type FieldCode,
} from "@/lib/contact/contact-shape";
import { requestRipple, type RippleOutcome } from "@/lib/ripple";
import { skyMessage, type SkyMessageStore } from "@/lib/sky-message";

// The contact form's state, with no React in it: what the visitor has typed,
// where a send stands, and the one request to the handler. The island draws
// what this holds and calls it; nothing here touches the page.

export const CONTACT_ENDPOINT = "/api/contact";

/** The longest the form waits for the handler's answer before it gives up. */
export const SEND_LIMIT_MS = 20_000;

/**
 * The longest a press of Send waits, quietly, for the security check to hand
 * over its token: long enough for a renewal or a load nearly done, short
 * enough that a check waiting on the visitor is named at once
 * (check-pending, D-199).
 */
export const CHECK_WAIT_MS = 1_500;

/** Who a message is from when the visitor chose no pill. */
export const DEFAULT_ROLE: ContactRole = "other";

/** The fields a visitor fills in, in the order they stand in the form. */
export const VISIBLE_FIELDS = ["role", "name", "email", "message"] as const;
export type VisibleField = (typeof VISIBLE_FIELDS)[number];

export type FormValues = {
  role: ContactRole | "";
  name: string;
  email: string;
  message: string;
};

export type FormFieldErrors = Partial<Record<VisibleField, FieldCode>>;

/** Every way a send ends without the server's ok, but for the unknown one. */
export type FailureCode = Exclude<ContactCode, "unknown">;

/**
 * idle: nothing to say. invalid: a field needs a change. pending: Send was
 * pressed and no answer has come. sent: the server answered ok, and only
 * then. failed: the message did not go, for the reason the code names; the
 * one exception is send-unknown, where the mail may have left. unknown: the
 * request left and no answer came, so it may have arrived.
 */
export type FormStatus =
  | { kind: "idle" }
  | { kind: "invalid"; fields: FormFieldErrors }
  | { kind: "pending" }
  | { kind: "sent"; name: string; email: string; rippled: boolean }
  | { kind: "failed"; code: FailureCode }
  | { kind: "unknown" };

export type FormSnapshot = {
  values: FormValues;
  status: FormStatus;
  /** Counts the answers after which the security check must start again. */
  widgetResets: number;
  /** Counts the presses of Send that have ended, so focus moves once each. */
  settled: number;
};

export type ContactFormSession = {
  getSnapshot(): FormSnapshot;
  subscribe(listener: () => void): () => void;
  setValue(field: VisibleField, value: string): void;
  /** The check's token, or null when it has run out or been cleared. */
  setToken(token: string | null): void;
  /** The check did not load, or reported an error it cannot get past. */
  setWidgetBlocked(): void;
  /** Send was pressed. A second press while one is under way does nothing. */
  submit(): Promise<void>;
  /** After a sent message: the empty form again. */
  again(): void;
  /** Ends what is under way (the request, the waits). Safe to call twice. */
  stop(): void;
};

export type ContactFormSessionOptions = {
  fetch?: typeof fetch;
  sky?: Pick<SkyMessageStore, "setText" | "send" | "reset">;
  ripple?: () => RippleOutcome;
  makeId?: () => string;
  isOnline?: () => boolean;
};

const EMPTY: FormValues = { role: "", name: "", email: "", message: "" };

// randomUUID exists only in a secure context; the fallback builds the same
// version 4 shape from getRandomValues, which every context has.
function makeUuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10).join(""),
  ].join("-");
}

function visibleErrors(fields: ContactFieldErrors): FormFieldErrors {
  const errors: FormFieldErrors = {};
  for (const field of VISIBLE_FIELDS) {
    const code = fields[field];
    if (code !== undefined) errors[field] = code;
  }
  return errors;
}

function asRole(value: string): ContactRole | "" {
  return CONTACT_ROLES.find((role) => role === value) ?? "";
}

// What is sent: the visible values, with no choice of pill sent as
// DEFAULT_ROLE, so the role is never an error the visitor has to fix.
function toSend(values: FormValues) {
  return { ...values, role: values.role === "" ? DEFAULT_ROLE : values.role };
}

// The answers of the mail service itself, by which this press sent nothing:
// the next one is a new submission. At worst, after an earlier press with no
// answer, the message arrives twice, and never not at all. Every other refusal
// comes before the mail is asked for, or cannot say whether it left.
const MAIL_REFUSED: ReadonlySet<ContactCode> = new Set<ContactCode>([
  "rate-limited",
  "quota-day",
  "quota-month",
  "send-failed",
]);

type TokenWait = "token" | "blocked" | "timeout" | "stopped";

export function createContactFormSession({
  fetch: send = (...args) => fetch(...args),
  sky = skyMessage,
  ripple = requestRipple,
  makeId = makeUuid,
  isOnline = () => navigator.onLine !== false,
}: ContactFormSessionOptions = {}): ContactFormSession {
  let snapshot: FormSnapshot = {
    values: EMPTY,
    status: { kind: "idle" },
    widgetResets: 0,
    settled: 0,
  };
  const listeners = new Set<() => void>();

  let token: string | null = null;
  let isBlocked = false;
  let isBusy = false;
  // Raised by stop(), so a send that was under way knows it was ended.
  let epoch = 0;
  let request: AbortController | null = null;
  let endWait: ((outcome: TokenWait) => void) | null = null;
  // The id of a send whose outcome is unknown, with the text it carried: the
  // same message sent again keeps it, so the mail service sees one submission
  // and not two. Only the mail's own answer ends it: a press that stops
  // before the mail service says nothing of the send before it.
  let retry: { id: string; text: string } | null = null;
  const idFor = (text: string) =>
    retry !== null && retry.text === text ? retry.id : makeId();

  const set = (next: Partial<FormSnapshot>) => {
    snapshot = { ...snapshot, ...next };
    for (const listener of [...listeners]) listener();
  };
  const settle = (status: FormStatus) => {
    set({ status, settled: snapshot.settled + 1 });
  };
  const isSent = () => snapshot.status.kind === "sent";
  // A token is single use: after any answer the check starts again.
  const renewCheck = () => {
    token = null;
    set({ widgetResets: snapshot.widgetResets + 1 });
  };

  function waitForToken(): Promise<TokenWait> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish("timeout"), CHECK_WAIT_MS);
      function finish(outcome: TokenWait) {
        clearTimeout(timer);
        endWait = null;
        resolve(outcome);
      }
      endWait = finish;
    });
  }

  type Sent =
    | { kind: "answer"; answer: ContactAnswer | null; status: number }
    | { kind: "no-answer" }
    | { kind: "stopped" };

  async function post(body: string, started: number): Promise<Sent> {
    const controller = new AbortController();
    request = controller;
    const timer = setTimeout(() => controller.abort(), SEND_LIMIT_MS);
    try {
      const response = await send(CONTACT_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        cache: "no-store",
        signal: controller.signal,
      });
      // The time limit covers the body too: the signal ends this read.
      const json: unknown = await response.json().catch(() => null);
      if (epoch !== started) return { kind: "stopped" };
      return {
        kind: "answer",
        answer: readAnswer(json),
        status: response.status,
      };
    } catch {
      if (epoch !== started) return { kind: "stopped" };
      return { kind: "no-answer" };
    } finally {
      clearTimeout(timer);
      if (request === controller) request = null;
    }
  }

  async function run(): Promise<void> {
    const started = epoch;
    const text = JSON.stringify(snapshot.values);
    let id = idFor(text);

    // The visible fields first, by the rules the handler itself runs.
    const first = parseContact({
      id,
      ...toSend(snapshot.values),
      ...(token === null ? {} : { token }),
    });
    if (!first.ok) {
      const fields = visibleErrors(first.fields);
      if (Object.keys(fields).length > 0) {
        settle({ kind: "invalid", fields });
        return;
      }
    }

    if (token === null) {
      if (isBlocked) {
        settle({ kind: "failed", code: "widget-blocked" });
        return;
      }
      // The check is still loading or renewing: Send waits for it, briefly.
      set({ status: { kind: "pending" } });
      const waited = await waitForToken();
      if (waited === "stopped") return;
      if (waited === "blocked") {
        settle({ kind: "failed", code: "widget-blocked" });
        return;
      }
      if (waited === "timeout" || token === null) {
        settle({ kind: "failed", code: "check-pending" });
        return;
      }
    }

    // Read again: the text may have changed while Send waited for the check,
    // and a kept id belongs to its own text alone.
    const sentText = JSON.stringify(snapshot.values);
    if (sentText !== text) id = idFor(sentText);
    const parsed = parseContact({ id, ...toSend(snapshot.values), token });
    if (!parsed.ok) {
      const fields = visibleErrors(parsed.fields);
      if (Object.keys(fields).length > 0) {
        settle({ kind: "invalid", fields });
        return;
      }
      // The id or the token was refused: nothing the visitor can correct.
      renewCheck();
      settle({ kind: "failed", code: "invalid" });
      return;
    }

    set({ status: { kind: "pending" } });
    if (!isOnline()) {
      // Nothing left the device, so the token is unspent and stays.
      settle({ kind: "failed", code: "offline" });
      return;
    }

    const result = await post(JSON.stringify(parsed.value), started);
    if (result.kind === "stopped") return;
    renewCheck();

    // Once the request has left, a missing answer is never "offline": the
    // device may have dropped after the server had it. The id stays for the
    // same text, so a second press cannot send it twice.
    if (result.kind === "no-answer") {
      retry = { id, text: sentText };
      settle({ kind: "unknown" });
      return;
    }

    const { answer, status } = result;
    // The host's rate limit on this address answers before the handler runs,
    // in its own words. Nothing was sent, and an id kept from an earlier press
    // stays, since that one may have left.
    if (answer === null && status === CONTACT_STATUS["rate-limited"]) {
      settle({ kind: "failed", code: "rate-limited" });
      return;
    }
    // A body that is not one of the handler's shapes is no answer at all,
    // and an ok counts only with the handler's own 200.
    if (answer === null || (answer.ok && status !== 200)) {
      retry = { id, text: sentText };
      settle({ kind: "unknown" });
      return;
    }
    if (answer.ok || MAIL_REFUSED.has(answer.code)) {
      retry = null;
    } else if (answer.code === "send-unknown") {
      // The mail service did not confirm: the mail may have left, so the id
      // stays for the same text, as after no answer (D-186).
      retry = { id, text: sentText };
    }

    if (answer.ok) {
      // Only here, on the server's ok (REQ-FORM-04): the sky lights the
      // traced constellation and the field sends its ripple. Both are
      // extras: should either throw, the message still shows as sent.
      let rippled = false;
      try {
        sky.send();
        rippled = ripple().played;
      } catch {
        rippled = false;
      }
      settle({
        kind: "sent",
        name: parsed.value.name,
        email: parsed.value.email,
        rippled,
      });
      return;
    }

    if (answer.code === "invalid") {
      const fields = visibleErrors(answer.fields ?? {});
      if (Object.keys(fields).length > 0) {
        settle({ kind: "invalid", fields });
        return;
      }
    }
    settle({ kind: "failed", code: answer.code });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setValue(field, value) {
      const next = field === "role" ? asRole(value) : value;
      if (snapshot.values[field] === next) return;
      const values = { ...snapshot.values, [field]: next };
      let { status } = snapshot;
      // A marked field loses its mark once it is changed; the others keep
      // theirs. No other state is touched: a failure stays on screen until
      // the next press, and the text is never cleared by one.
      if (status.kind === "invalid" && status.fields[field] !== undefined) {
        const fields = { ...status.fields };
        delete fields[field];
        status =
          Object.keys(fields).length > 0
            ? { kind: "invalid", fields }
            : { kind: "idle" };
      }
      set({ values, status });
      sky.setText(`${values.name} ${values.message}`);
    },
    setToken(next) {
      token = next;
      if (next === null) return;
      isBlocked = false;
      const { status } = snapshot;
      if (status.kind === "failed" && status.code === "widget-blocked") {
        set({ status: { kind: "idle" } });
      }
      endWait?.("token");
    },
    setWidgetBlocked() {
      isBlocked = true;
      token = null;
      if (endWait !== null) {
        endWait("blocked");
        return;
      }
      // Said at once, before any press, so Send is never a dead end.
      if (snapshot.status.kind === "idle") {
        set({ status: { kind: "failed", code: "widget-blocked" } });
      }
    },
    async submit() {
      if (isBusy || isSent()) return;
      isBusy = true;
      try {
        await run();
      } catch {
        // Nothing in run is meant to throw. Should something, the press
        // still ends in words with a way forward, never a dead button:
        // whether anything left is not known, so it is the unknown state.
        // Read through a call: the check at the top of submit narrowed the
        // status, and run may have changed it since.
        if (!isSent()) settle({ kind: "unknown" });
      } finally {
        isBusy = false;
      }
    },
    again() {
      if (isBusy) return;
      token = null;
      retry = null;
      sky.reset();
      set({ values: EMPTY, status: { kind: "idle" } });
    },
    stop() {
      epoch += 1;
      const hadRequest = request !== null;
      request?.abort();
      request = null;
      endWait?.("stopped");
      if (snapshot.status.kind === "pending") {
        // A request that had left may still arrive; a wait for the check
        // sent nothing.
        set({ status: hadRequest ? { kind: "unknown" } : { kind: "idle" } });
      }
      sky.reset();
    },
  };
}
