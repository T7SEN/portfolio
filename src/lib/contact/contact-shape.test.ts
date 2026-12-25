// @vitest-environment node
import { describe, expect, test } from "vitest";

import {
  CLIENT_CODES,
  CONTACT_FIELDS,
  CONTACT_LIMITS,
  CONTACT_ROLES,
  CONTACT_STATUS,
  ROLE_LABELS,
  SERVER_CODES,
  isEmailAddress,
  parseContact,
  readAnswer,
  type ContactPayload,
} from "./contact-shape";

const ID = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";

// Built the way the form builds it: a UUID made once a submission, the role's
// value, the three typed fields and Turnstile's token, sent as JSON.
function formPayload(over: Partial<Record<string, unknown>> = {}) {
  const payload: ContactPayload = {
    id: ID,
    role: "recruiter",
    name: "Ada Example",
    email: "ada@example.com",
    message: "Hello.\nA second line,\twith a tab.",
    token: "XXXX.DUMMY.TOKEN.XXXX",
  };
  return { ...payload, ...over };
}

function fieldsOf(value: unknown) {
  const result = parseContact(value);
  if (result.ok) throw new Error("expected a refusal");
  return result.fields;
}

describe("the shared shape", () => {
  test("REQ-FORM-06 the limits, roles and codes are the agreed ones", () => {
    expect(CONTACT_LIMITS).toEqual({
      name: 100,
      email: 254,
      message: 4000,
      token: 2048,
      bodyBytes: 24576,
    });
    expect(CONTACT_ROLES).toEqual(["recruiter", "client", "other"]);
    expect(ROLE_LABELS).toEqual({
      recruiter: "Recruiter",
      client: "Client",
      other: "Something else",
    });
    expect(CONTACT_FIELDS).toEqual([
      "id",
      "role",
      "name",
      "email",
      "message",
      "token",
    ]);
    expect(CONTACT_STATUS).toEqual({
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
      "send-unknown": 504,
    });
    expect(SERVER_CODES).toHaveLength(12);
    expect(CLIENT_CODES).toEqual([
      "unknown",
      "offline",
      "widget-blocked",
      "check-pending",
    ]);
  });
});

describe("parseContact", () => {
  test("REQ-FORM-06 the form's own payload passes the handler's parser", () => {
    // Through JSON, as the request carries it.
    const wire = JSON.parse(JSON.stringify(formPayload())) as unknown;
    expect(parseContact(wire)).toEqual({ ok: true, value: formPayload() });
    for (const role of CONTACT_ROLES) {
      expect(parseContact(formPayload({ role })).ok).toBe(true);
    }
  });

  test("REQ-FORM-06 a payload at every limit passes and fits the body cap", () => {
    const local = "a".repeat(64);
    const domain = `${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.com`;
    const full = formPayload({
      // Three bytes for one unit of the limit is the most UTF-8 takes: an
      // emoji's four are spread over two.
      name: "\u4E2D".repeat(CONTACT_LIMITS.name),
      email: `${local}@${domain}`,
      message: "\u4E2D".repeat(CONTACT_LIMITS.message),
      token: "t".repeat(CONTACT_LIMITS.token),
    });
    expect((full.email as string).length).toBe(CONTACT_LIMITS.email);
    expect(parseContact(full).ok).toBe(true);
    const bytes = new TextEncoder().encode(JSON.stringify(full)).byteLength;
    expect(bytes).toBeLessThanOrEqual(CONTACT_LIMITS.bodyBytes);
  });

  test("REQ-FORM-06 the ends are trimmed and the message keeps its lines", () => {
    const result = parseContact(
      formPayload({
        name: "  Ada Example ",
        email: " ada@example.com ",
        message: "\n One\r\nTwo\tThree Four \n",
      }),
    );
    expect(result).toEqual({
      ok: true,
      value: formPayload({ message: "One\r\nTwo\tThree Four" }),
    });
  });

  test("REQ-FORM-06 refuses unknown fields", () => {
    expect(parseContact(formPayload({ subject: "Hi" }))).toEqual({
      ok: false,
      code: "invalid",
      fields: {},
    });
    expect(parseContact(formPayload({ html: "<b>x</b>" })).ok).toBe(false);
    const proto = JSON.parse(
      `{"__proto__":{"x":1},"id":"${ID}","role":"client","name":"A","email":"a@b.co","message":"m","token":"t"}`,
    ) as unknown;
    expect(parseContact(proto).ok).toBe(false);
  });

  test("REQ-FORM-06 refuses anything that is not an object", () => {
    for (const value of [
      null,
      undefined,
      "text",
      7,
      true,
      [],
      [formPayload()],
    ]) {
      expect(parseContact(value)).toEqual({
        ok: false,
        code: "invalid",
        fields: {},
      });
    }
  });

  test("REQ-FORM-06 a missing or empty field is required", () => {
    expect(fieldsOf({})).toEqual({
      id: "required",
      role: "required",
      name: "required",
      email: "required",
      message: "required",
      token: "required",
    });
    expect(
      fieldsOf(formPayload({ name: "   ", message: "\n\t ", role: "" })),
    ).toEqual({ name: "required", message: "required", role: "required" });
  });

  test("REQ-FORM-06 refuses wrong types", () => {
    expect(
      fieldsOf(
        formPayload({
          id: 7,
          role: ["recruiter"],
          name: { first: "Ada" },
          email: ["ada@example.com"],
          message: 12,
          token: true,
        }),
      ),
    ).toEqual({
      id: "invalid",
      role: "invalid",
      name: "invalid",
      email: "invalid",
      message: "invalid",
      token: "invalid",
    });
  });

  test("REQ-FORM-06 refuses over-long values", () => {
    expect(
      fieldsOf(
        formPayload({
          name: "n".repeat(CONTACT_LIMITS.name + 1),
          email: `${"a".repeat(250)}@b.co`,
          message: "m".repeat(CONTACT_LIMITS.message + 1),
          token: "t".repeat(CONTACT_LIMITS.token + 1),
        }),
      ),
    ).toEqual({
      name: "too-long",
      email: "too-long",
      message: "too-long",
      token: "too-long",
    });
  });

  test("REQ-FORM-06 refuses line breaks and control characters", () => {
    const breaks = ["\r", "\n", "\r\n", " ", " ", "\u0085"];
    for (const lineBreak of breaks) {
      expect(
        fieldsOf(formPayload({ name: `Ada${lineBreak}Bcc: x@example.com` })),
      ).toEqual({ name: "invalid" });
      expect(
        fieldsOf(
          formPayload({
            email: `ada@example.com${lineBreak}Bcc: x@example.com`,
          }),
        ),
      ).toEqual({ email: "invalid" });
    }
    // A break at the very end is refused too, not trimmed away.
    expect(fieldsOf(formPayload({ name: "Ada\n" }))).toEqual({
      name: "invalid",
    });
    expect(fieldsOf(formPayload({ email: "ada@example.com\r\n" }))).toEqual({
      email: "invalid",
    });
    for (const control of ["\u0000", "\u0007", "\u0009", "\u001b", "\u007f"]) {
      expect(fieldsOf(formPayload({ name: `Ada${control}` }))).toEqual({
        name: "invalid",
      });
    }
    // The message keeps tabs and line breaks and nothing else below a space.
    for (const control of ["\u0000", "\u0008", "\u000b", "\u001b", "\u007f"]) {
      expect(fieldsOf(formPayload({ message: `Hello${control}` }))).toEqual({
        message: "invalid",
      });
    }
    expect(fieldsOf(formPayload({ token: "tok\nen" }))).toEqual({
      token: "invalid",
    });
    expect(fieldsOf(formPayload({ token: "tok en" }))).toEqual({
      token: "invalid",
    });
    expect(fieldsOf(formPayload({ message: "half \ud83c pair" }))).toEqual({
      message: "invalid",
    });
  });

  test("REQ-FORM-06 half a surrogate pair is refused anywhere in the text and a whole pair kept, with no String.prototype.isWellFormed (Firefox 111 to 118)", () => {
    const original = Object.getOwnPropertyDescriptor(
      String.prototype,
      "isWellFormed",
    );
    Reflect.deleteProperty(String.prototype, "isWellFormed");
    try {
      for (const message of [
        "\ud83c",
        "end \ud83c",
        "\udf89 start",
        "low \udf89 alone",
        "two highs \ud83c\ud83c\udf89",
      ]) {
        expect(fieldsOf(formPayload({ message })), message).toEqual({
          message: "invalid",
        });
      }
      for (const message of [
        "a party \ud83c\udf89",
        "\ud83c\udf89\ud83c\udf89",
      ]) {
        expect(parseContact(formPayload({ message })).ok, message).toBe(true);
      }
    } finally {
      if (original) {
        Object.defineProperty(String.prototype, "isWellFormed", original);
      }
    }
  });

  test("REQ-FORM-06 refuses more than one address and a display name", () => {
    const refused = [
      "ada@example.com, x@example.com",
      "ada@example.com,x@example.com",
      "ada@example.com;x@example.com",
      "ada@example.com x@example.com",
      "Ada <ada@example.com>",
      "<ada@example.com>",
      '"ada"@example.com',
      "ada@example.com@example.org",
      "ada@localhost",
      "ada@.example.com",
      "ada@example..com",
      "ada",
      "@example.com",
    ];
    for (const email of refused) {
      expect(fieldsOf(formPayload({ email }))).toEqual({ email: "invalid" });
      expect(isEmailAddress(email)).toBe(false);
    }
    expect(isEmailAddress("first.last+tag@mail.example.co.uk")).toBe(true);
  });

  test("REQ-FORM-06 refuses a role outside the three values", () => {
    for (const role of ["Recruiter", "admin", "recruiter ", "__proto__", 1]) {
      expect(fieldsOf(formPayload({ role }))).toEqual({ role: "invalid" });
    }
  });

  test("REQ-FORM-06 refuses an id that is not a UUID", () => {
    const refused = [
      "1",
      "not-a-uuid",
      ID.replaceAll("-", ""),
      `${ID}0`,
      `{${ID}}`,
      "3f2b8c1e-9a4d-0e6f-8b1a-2c3d4e5f6a7b",
      "3f2b8c1e-9a4d-4e6f-7b1a-2c3d4e5f6a7b",
    ];
    for (const id of refused) {
      expect(Object.keys(fieldsOf(formPayload({ id })))).toEqual(["id"]);
    }
    expect(parseContact(formPayload({ id: ID.toUpperCase() })).ok).toBe(true);
    expect(parseContact(formPayload({ id: crypto.randomUUID() })).ok).toBe(
      true,
    );
  });

  test("REQ-FORM-06 a refusal never echoes what was sent", () => {
    const marker = "ZZ-marker-ZZ";
    const result = parseContact({
      id: marker,
      role: marker,
      name: `${marker}\n`,
      email: marker,
      message: `${marker}\u0000`,
      token: `${marker} `,
      [marker]: marker,
    });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(marker);
    const named = parseContact(
      formPayload({ email: marker, name: `${marker}\n` }),
    );
    expect(named).toEqual({
      ok: false,
      code: "invalid",
      fields: { name: "invalid", email: "invalid" },
    });
  });
});

describe("readAnswer", () => {
  test("REQ-FORM-04 reads the handler's fixed shapes and nothing else", () => {
    expect(readAnswer({ ok: true })).toEqual({ ok: true });
    for (const code of SERVER_CODES) {
      expect(readAnswer({ ok: false, code })).toEqual({ ok: false, code });
    }
    expect(
      readAnswer({
        ok: false,
        code: "invalid",
        fields: { name: "required", email: "nonsense", extra: "invalid" },
      }),
    ).toEqual({ ok: false, code: "invalid", fields: { name: "required" } });
    for (const value of [
      null,
      "ok",
      {},
      { ok: "true" },
      { ok: false },
      { ok: false, code: "unknown" },
      { ok: false, code: "made-up" },
    ]) {
      expect(readAnswer(value)).toBeNull();
    }
  });
});
