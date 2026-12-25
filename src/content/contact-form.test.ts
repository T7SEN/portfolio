import { describe, expect, it } from "vitest";

import {
  CLIENT_CODES,
  CONTACT_LIMITS,
  CONTACT_ROLES,
  ROLE_LABELS,
  SERVER_CODES,
} from "@/lib/contact/contact-shape";

import { contactFormCopy } from "./contact-form";
import { site } from "./site";

// An en dash, an em dash, an exclamation mark or a spaced hyphen.
const DASH_OR_BANG = /[\u2013\u2014!]|\x20-\x20/;

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(strings);
  }
  return [];
}

const CODES = [...SERVER_CODES, ...CLIENT_CODES];
const FAULTS = ["required", "too-long", "invalid"] as const;

describe("contact form words", () => {
  it("REQ-FORM-02 the group is I'm writing as, with the server's three roles in order and its labels", () => {
    expect(contactFormCopy.name).toBe("Contact form");
    expect(contactFormCopy.role.label).toBe("I'm writing as");
    expect(contactFormCopy.role.options.map(({ id }) => id)).toEqual([
      ...CONTACT_ROLES,
    ]);
    expect(contactFormCopy.role.options.map(({ label }) => label)).toEqual([
      "Recruiter",
      "Client",
      "Something else",
    ]);
    for (const { id, label } of contactFormCopy.role.options) {
      expect(label).toBe(ROLE_LABELS[id]);
    }
  });

  it("REQ-FORM-02 the fields are Name, Email and Message, with the preview's placeholders, and a label is never its placeholder", () => {
    const { name, email, message } = contactFormCopy.fields;
    expect([name.label, email.label, message.label]).toEqual([
      "Name",
      "Email",
      "Message",
    ]);
    expect(message.placeholder).toBe("What are you building, and by when?");
    for (const field of [name, email, message]) {
      expect(field.placeholder).not.toBe(field.label);
    }
    expect(contactFormCopy.promise).toBe("I only use your details to reply.");
    expect(contactFormCopy.send.label).toBe("Send message");
    expect(contactFormCopy.send.pending).not.toBe(contactFormCopy.send.label);
    expect(contactFormCopy.check).toMatch(/security check/i);
    expect(contactFormCopy.check).toContain("Cloudflare Turnstile");
  });

  it("REQ-FORM-03 every field has its own words for required, too-long and invalid", () => {
    for (const field of ["role", "name", "email", "message"] as const) {
      expect(Object.keys(contactFormCopy.errors[field]).sort()).toEqual(
        [...FAULTS].sort(),
      );
      for (const fault of FAULTS) {
        expect(contactFormCopy.errors[field][fault].trim()).not.toBe("");
      }
    }
    expect(contactFormCopy.errors.message.required).toBe(
      "Add a message before sending, even one line.",
    );
    // Each of the three typed fields says its own thing for each fault.
    const typed = (["name", "email", "message"] as const).flatMap((field) =>
      FAULTS.map((fault) => contactFormCopy.errors[field][fault]),
    );
    expect(new Set(typed).size).toBe(typed.length);
  });

  it("REQ-FORM-06 the too-long lines state the shared limits", () => {
    const { name, email, message } = contactFormCopy.errors;
    expect(name["too-long"]).toContain(String(CONTACT_LIMITS.name));
    expect(email["too-long"]).toContain(String(CONTACT_LIMITS.email));
    expect(message["too-long"]).toContain(
      CONTACT_LIMITS.message.toLocaleString("en-GB"),
    );
  });

  it("REQ-FORM-04 every code of the shared list, the server's and the form's own, has words and a way forward", () => {
    expect(Object.keys(contactFormCopy.failures).sort()).toEqual(
      [...CODES].sort(),
    );
    for (const code of CODES) {
      const { text, next } = contactFormCopy.failures[code];
      expect(text.trim()).not.toBe("");
      expect(next.trim()).not.toBe("");
    }
    // Each failure has its own state: no two share their words.
    const texts = CODES.map((code) => contactFormCopy.failures[code].text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("REQ-FORM-04 no failure reads as a send: each says the message was not sent, may not have arrived, or cannot be sent", () => {
    for (const code of CODES) {
      const { text, next } = contactFormCopy.failures[code];
      expect(text).toMatch(/was not sent|may not have arrived|cannot send/);
      for (const line of [text, next]) {
        expect(line).not.toMatch(/thank|message sent|success|delivered/i);
      }
    }
    // In these two the mail may have left, so neither says it was not sent.
    for (const code of ["unknown", "send-unknown"] as const) {
      expect(contactFormCopy.failures[code].text).toMatch(
        /may not have arrived/,
      );
      expect(contactFormCopy.failures[code].text).not.toMatch(/was not sent/);
    }
    // The general refusal shows when no visible field is at fault, so it
    // points at none.
    expect(contactFormCopy.failures.invalid.next).not.toMatch(/marked/);
    expect(contactFormCopy.failures.invalid.address).toBe(true);
    expect(contactFormCopy.failures.unknown.next).toContain(site.email);
    expect(contactFormCopy.failures["quota-day"].next).toMatch(/tomorrow/);
    expect(contactFormCopy.failures["quota-day"].next).toContain(site.email);
  });

  it("REQ-FORM-04 a way forward names the public address exactly where its flag says so", () => {
    for (const code of CODES) {
      const { next, address } = contactFormCopy.failures[code];
      expect(next.includes(site.email)).toBe(address);
    }
    // A blocked check and a form that is not set up leave only the address.
    expect(contactFormCopy.failures["widget-blocked"].address).toBe(true);
    expect(contactFormCopy.failures["not-configured"].address).toBe(true);
  });

  it("REQ-FORM-04 REQ-FORM-05 the sent state thanks by name and address, and keeps the ripple line apart", () => {
    const thanks = contactFormCopy.sent.thanks("Sam", "sam@example.com");
    expect(contactFormCopy.sent.title).toBe("Message sent.");
    expect(thanks).toBe("Thank you, Sam. I will reply to sam@example.com.");
    expect(contactFormCopy.sent.ripple).toBe(
      "The field behind this page just rippled once.",
    );
    // The thanks never claims a ripple: the form adds that line only when
    // one ran.
    expect(thanks).not.toMatch(/ripple|field/);
    expect(contactFormCopy.sent.again).toBe("Send another message");
  });

  it("REQ-FORM-02 with scripts off the line gives the address in place of fields that cannot send", () => {
    expect(contactFormCopy.noScript).toContain(site.email);
    expect(contactFormCopy.noScript).toMatch(/JavaScript/);
  });

  it("REQ-HYG-06 no dash as punctuation and no exclamation mark", () => {
    const texts = [
      ...strings(contactFormCopy),
      contactFormCopy.sent.thanks("Sam", "sam@example.com"),
    ];
    expect(texts.length).toBeGreaterThan(40);
    for (const text of texts) expect(text).not.toMatch(DASH_OR_BANG);
  });
});
