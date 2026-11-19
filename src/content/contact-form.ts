import type {
  ContactCode,
  ContactRole,
  FieldCode,
} from "@/lib/contact/contact-shape";

import { site } from "./site";
import type { Text } from "./types";

/** Who the visitor writes as; the server accepts these three values only. */
export type ContactRoleId = ContactRole;

/** The fields a visitor fills in, each with its own error line. */
export type ContactFieldId = "role" | "name" | "email" | "message";

/** What the server, or the form before it, found wrong with a field. */
export type ContactFieldFault = FieldCode;

/**
 * Every way a send can end without the server's ok: the server's answers,
 * and the form's own four (the request left and no answer came, the request
 * never left, the security check's script did not load, Send pressed before
 * the check had finished). The type is the
 * shared list's, so a code added there does not compile here without words.
 */
export type ContactFailure = ContactCode;

/**
 * A failure in words: what happened, then what the visitor can do. address
 * is true where the way forward names the public address, so the form can
 * show it as a link beside the words.
 */
export type ContactFailureWords = { text: Text; next: Text; address: boolean };

export type ContactFormCopy = {
  /** The form's accessible name. */
  name: Text;
  role: {
    /** The radio group's label, shown over the pills. */
    label: Text;
    options: readonly { id: ContactRoleId; label: Text }[];
  };
  fields: {
    name: { label: Text; placeholder: Text };
    email: { label: Text; placeholder: Text };
    message: { label: Text; placeholder: Text };
  };
  /** Under the fields: what the details are used for. */
  promise: Text;
  /** Beside the security check's box. */
  check: Text;
  /** The panel's heading on /contact; the home chapter's title says it there. */
  heading: Text;
  send: { label: Text; pending: Text };
  errors: Record<ContactFieldId, Record<ContactFieldFault, Text>>;
  failures: Record<ContactFailure, ContactFailureWords>;
  sent: {
    title: Text;
    thanks: (name: Text, email: Text) => Text;
    /** Shown only when a ripple ran on this device (A14). */
    ripple: Text;
    again: Text;
  };
  /** With scripts off, in the fields' place: the form cannot send. */
  noScript: Text;
};

const writeInstead = `write to ${site.email}`;

// The form's words (phase P6). The labels, the placeholders, the message's
// required line and the sent state are the preview's; every failure line is a
// draft for T7SEN's review. A failure never reads as a send: each says the
// message was not sent, or that it may not have arrived (REQ-FORM-04).
export const contactFormCopy = {
  name: "Contact form",
  role: {
    label: "I'm writing as",
    options: [
      { id: "recruiter", label: "Recruiter" },
      { id: "client", label: "Client" },
      { id: "other", label: "Something else" },
    ],
  },
  fields: {
    name: { label: "Name", placeholder: "Your name" },
    email: { label: "Email", placeholder: "you@company.com" },
    message: {
      label: "Message",
      placeholder: "What are you building, and by when?",
    },
  },
  promise: "I only use your details to reply.",
  check: "Security check by Cloudflare Turnstile.",
  heading: "Send a message",
  send: { label: "Send message", pending: "Sending" },
  // The numbers are the shared limits of the form and the server (name 100,
  // email 254, message 4,000 characters); the test holds them to the list.
  errors: {
    role: {
      // Not shown: a send with no choice goes as Something else [T7SEN,
      // 18 Nov 2026]. The record keeps every field code.
      required: "Choose one of the three options.",
      "too-long": "Choose one of the three options.",
      invalid: "Choose one of the three options.",
    },
    name: {
      required: "Add your name.",
      "too-long": "Keep your name to 100 characters or fewer.",
      invalid: "Write your name on one line, in plain text.",
    },
    email: {
      required: "Add your email address, so I can reply.",
      "too-long": "Keep the email address to 254 characters or fewer.",
      invalid: "Enter one email address, such as you@company.com.",
    },
    message: {
      required: "Add a message before sending, even one line.",
      "too-long": "Keep the message to 4,000 characters or fewer.",
      invalid: "Write the message in plain text.",
    },
  },
  failures: {
    "wrong-type": {
      text: "The message was not sent. The server did not accept the form's request.",
      next: `Reload the page and send again, or ${writeInstead}.`,
      address: true,
    },
    "too-large": {
      text: "The message was not sent. It is larger than the server accepts.",
      next: `Shorten it and send again, or ${writeInstead}.`,
      address: true,
    },
    invalid: {
      text: "The message was not sent. One or more fields need a change.",
      next: "Check the marked fields and send again.",
      address: false,
    },
    "check-failed": {
      text: "The message was not sent. The security check did not pass.",
      next: `Complete the check again and send, or ${writeInstead}.`,
      address: true,
    },
    "check-expired": {
      text: "The message was not sent. The security check had run out or was already used.",
      next: "Complete the check again and send. Your text is still in the form.",
      address: false,
    },
    "check-unavailable": {
      text: "The message was not sent. The security check's service could not be reached, so nothing was checked.",
      next: `Try again in a minute, or ${writeInstead}.`,
      address: true,
    },
    "not-configured": {
      text: "The message was not sent. The form is not set up on this copy of the site.",
      next: `Until it is, ${writeInstead}.`,
      address: true,
    },
    "rate-limited": {
      text: "The message was not sent. Too many messages arrived at once.",
      next: `Wait a minute and send again, or ${writeInstead}.`,
      address: true,
    },
    "quota-day": {
      text: "The message was not sent. The form has reached its limit of emails for today.",
      next: `Try again tomorrow, or ${writeInstead}.`,
      address: true,
    },
    "quota-month": {
      text: "The message was not sent. The form has reached its limit of emails for this month.",
      next: `Until next month, ${writeInstead}.`,
      address: true,
    },
    "send-failed": {
      text: "The message was not sent. The mail service did not accept it.",
      next: `Send again, or ${writeInstead}.`,
      address: true,
    },
    "send-unknown": {
      text: "The message may not have arrived. The mail service did not confirm it.",
      next: `Your text is still in the form. Send again, or ${writeInstead}.`,
      address: true,
    },
    unknown: {
      text: "The message may not have arrived. No answer came back from the server.",
      next: `Your text is still in the form. To be sure it reaches me, ${writeInstead}.`,
      address: true,
    },
    offline: {
      text: "The message was not sent. This device looks offline, so the request never left.",
      next: "Reconnect and send again. Your text is still in the form.",
      address: false,
    },
    "check-pending": {
      text: "The message was not sent. Finish the security check above, then send.",
      next: "Your text is still in the form.",
      address: false,
    },
    "widget-blocked": {
      text: "The form cannot send from this browser. The security check did not load, and no message goes without it.",
      next: `Allow Cloudflare Turnstile and reload the page, or ${writeInstead}.`,
      address: true,
    },
  },
  sent: {
    title: "Message sent.",
    thanks: (name, email) =>
      `Thank you, ${name}. I will reply to ${email} by email.`,
    ripple: "Behind this page, the field sent one ripple across itself.",
    again: "Send another message",
  },
  noScript: `The form needs JavaScript for its security check. Without it, ${writeInstead}.`,
} as const satisfies ContactFormCopy;
