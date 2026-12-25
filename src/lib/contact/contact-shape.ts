// The contact message's shape, shared by the form and the route handler so the
// two cannot drift apart (REQ-FORM-06): the payload, its limits, the answer
// codes and the one parser both sides run. No server code and no imports, so
// the form's island takes it at almost no cost.

export const CONTACT_ROLES = ["recruiter", "client", "other"] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const ROLE_LABELS: Record<ContactRole, string> = {
  recruiter: "Recruiter",
  client: "Client",
  other: "Something else",
};

/**
 * Lengths are counted as the browser's maxlength counts them (UTF-16 units),
 * after the ends are trimmed. bodyBytes is the whole JSON body: 4,000 units
 * at 3 bytes each, the most UTF-8 takes for one, plus the other fields.
 */
export const CONTACT_LIMITS = {
  name: 100,
  email: 254,
  message: 4000,
  token: 2048,
  bodyBytes: 24576,
} as const;

export const CONTACT_FIELDS = [
  "id",
  "role",
  "name",
  "email",
  "message",
  "token",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

export type ContactPayload = {
  /**
   * A UUID made once a submission: the mail's idempotency key and, with the
   * token, the check's (checkKey in turnstile.ts).
   */
  id: string;
  role: ContactRole;
  name: string;
  email: string;
  message: string;
  /** Turnstile's token. */
  token: string;
};

export type FieldCode = "required" | "too-long" | "invalid";
export type ContactFieldErrors = Partial<Record<ContactField, FieldCode>>;

/** Every code the handler answers with, and its status. */
export const CONTACT_STATUS = {
  "wrong-type": 415,
  "too-large": 413,
  invalid: 400,
  "check-failed": 403,
  "check-expired": 403,
  "check-unavailable": 503,
  "not-configured": 503,
  "rate-limited": 429,
  "quota-day": 503,
  "quota-month": 503,
  "send-failed": 502,
  // The mail service did not confirm in time, or the request broke on its
  // way: the mail may have left, so the form keeps the submission's id for a
  // second press and never says "not sent" (D-186).
  "send-unknown": 504,
} as const;
export type ServerCode = keyof typeof CONTACT_STATUS;
export const SERVER_CODES = Object.keys(CONTACT_STATUS) as ServerCode[];

/**
 * Codes only the form produces. unknown: the request was sent and no answer
 * came. offline: the request never left. widget-blocked: the security check
 * did not load, or reported an error it cannot get past. check-pending: Send
 * was pressed before the check had handed over a token, so nothing left.
 */
export const CLIENT_CODES = [
  "unknown",
  "offline",
  "widget-blocked",
  "check-pending",
] as const;
export type ClientCode = (typeof CLIENT_CODES)[number];
export type ContactCode = ServerCode | ClientCode;

export type ContactAnswer =
  { ok: true } | { ok: false; code: ServerCode; fields?: ContactFieldErrors };

export type ContactParse =
  | { ok: true; value: ContactPayload }
  | { ok: false; code: "invalid"; fields: ContactFieldErrors };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// The pattern HTML gives for input type=email, with at least one dot in the
// domain. It has no room for a space, a comma, a semicolon, an angle bracket
// or a quote, so a value holds one address or does not match.
const EMAIL =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

// Printable ASCII with no space: Turnstile's tokens are nothing else.
const TOKEN = /^[\x21-\x7e]+$/;

/** One plain address: no display name, no list, no break. */
export function isEmailAddress(value: string): boolean {
  return value.length <= CONTACT_LIMITS.email && EMAIL.test(value);
}

/**
 * Control characters, and half a surrogate pair. A single line (the name, the
 * address) also refuses every line break, since those values sit next to mail
 * headers; the message keeps its tabs and line breaks. The pairs are checked
 * by hand: String.prototype.isWellFormed is missing from Firefox 111 to 118,
 * which Next.js 16.4.5's default browser targets include, and this runs in
 * the form as well as the handler.
 */
function hasForbiddenCharacter(text: string, multiline: boolean): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      // A high half counts only with a low half after it; past the end,
      // charCodeAt gives NaN, which is no low half.
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
    const lineBreak = code === 0x0a || code === 0x0d;
    const separator = code === 0x2028 || code === 0x2029;
    if (multiline && (code === 0x09 || lineBreak || separator)) continue;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || separator) return true;
  }
  return false;
}

type TextCheck = { ok: true; value: string } | { ok: false; code: FieldCode };

function readText(
  value: unknown,
  limit: number,
  multiline: boolean,
): TextCheck {
  if (value === undefined || value === null) {
    return { ok: false, code: "required" };
  }
  if (typeof value !== "string") return { ok: false, code: "invalid" };
  if (hasForbiddenCharacter(value, multiline)) {
    return { ok: false, code: "invalid" };
  }
  const text = value.trim();
  if (text === "") return { ok: false, code: "required" };
  if (text.length > limit) return { ok: false, code: "too-long" };
  return { ok: true, value: text };
}

const NOT_A_MESSAGE: ContactParse = { ok: false, code: "invalid", fields: {} };

/**
 * Reads an unknown value as a contact message. The failure names fields and
 * codes only: nothing that was sent is ever echoed back. A value that is not
 * an object, or holds a field that is not in CONTACT_FIELDS, fails with no
 * field named.
 */
export function parseContact(value: unknown): ContactParse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return NOT_A_MESSAGE;
  }
  const known: readonly string[] = CONTACT_FIELDS;
  if (Object.keys(value).some((key) => !known.includes(key))) {
    return NOT_A_MESSAGE;
  }
  const input = value as Partial<Record<ContactField, unknown>>;
  const fields: ContactFieldErrors = {};

  const id = readText(input.id, 36, false);
  if (!id.ok) fields.id = id.code;
  else if (!UUID.test(id.value)) fields.id = "invalid";

  const roles: readonly unknown[] = CONTACT_ROLES;
  if (input.role === undefined || input.role === null || input.role === "") {
    fields.role = "required";
  } else if (!roles.includes(input.role)) {
    fields.role = "invalid";
  }

  const name = readText(input.name, CONTACT_LIMITS.name, false);
  if (!name.ok) fields.name = name.code;

  const email = readText(input.email, CONTACT_LIMITS.email, false);
  if (!email.ok) fields.email = email.code;
  else if (!isEmailAddress(email.value)) fields.email = "invalid";

  const message = readText(input.message, CONTACT_LIMITS.message, true);
  if (!message.ok) fields.message = message.code;

  const token = readText(input.token, CONTACT_LIMITS.token, false);
  if (!token.ok) fields.token = token.code;
  else if (!TOKEN.test(token.value)) fields.token = "invalid";

  if (
    !id.ok ||
    !name.ok ||
    !email.ok ||
    !message.ok ||
    !token.ok ||
    Object.keys(fields).length > 0
  ) {
    return { ok: false, code: "invalid", fields };
  }
  return {
    ok: true,
    value: {
      id: id.value,
      role: input.role as ContactRole,
      name: name.value,
      email: email.value,
      message: message.value,
      token: token.value,
    },
  };
}

/**
 * Reads the handler's answer on the form's side. Null for anything that is
 * not one of its fixed shapes, which the form treats as no answer at all.
 */
export function readAnswer(value: unknown): ContactAnswer | null {
  if (typeof value !== "object" || value === null) return null;
  const answer = value as { ok?: unknown; code?: unknown; fields?: unknown };
  if (answer.ok === true) return { ok: true };
  if (answer.ok !== false || typeof answer.code !== "string") return null;
  const code = SERVER_CODES.find((known) => known === answer.code);
  if (!code) return null;
  if (typeof answer.fields !== "object" || answer.fields === null) {
    return { ok: false, code };
  }
  const fields: ContactFieldErrors = {};
  const sent = answer.fields as Record<string, unknown>;
  for (const field of CONTACT_FIELDS) {
    const fieldCode = sent[field];
    if (
      fieldCode === "required" ||
      fieldCode === "too-long" ||
      fieldCode === "invalid"
    ) {
      fields[field] = fieldCode;
    }
  }
  return { ok: false, code, fields };
}
