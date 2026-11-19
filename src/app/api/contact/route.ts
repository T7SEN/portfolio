import {
  CONTACT_LIMITS,
  CONTACT_STATUS,
  parseContact,
  type ContactAnswer,
  type ContactFieldErrors,
  type ServerCode,
} from "@/lib/contact/contact-shape";
import { createMailClient, sendContactMail } from "@/lib/contact/mail";
import { readJsonBody } from "@/lib/contact/read-body";
import { verifyTurnstile } from "@/lib/contact/turnstile";
import { readContactEnv } from "@/lib/env";

// The site's one function (REQ-FORM-01). Cheapest check first, and each
// failure answers with its own code (REQ-FORM-04). There is no switch that
// skips a step: without its environment the handler refuses to send.

export const runtime = "nodejs";

const HEADERS = { "Cache-Control": "no-store" };

// One line a request: the status, the code and at most a fixed word or the
// names of variables. Never the payload and never an error object, which
// could carry it.
function log(status: number, code: string, detail = ""): void {
  const line = `contact ${status} ${code}${detail ? ` ${detail}` : ""}`;
  if (status === 200) console.info(line);
  else console.warn(line);
}

function sent(): Response {
  log(200, "ok");
  const answer: ContactAnswer = { ok: true };
  return Response.json(answer, { status: 200, headers: HEADERS });
}

function refuse(
  code: ServerCode,
  detail = "",
  fields?: ContactFieldErrors,
): Response {
  const status = CONTACT_STATUS[code];
  log(status, code, detail);
  const answer: ContactAnswer = fields
    ? { ok: false, code, fields }
    : { ok: false, code };
  return Response.json(answer, { status, headers: HEADERS });
}

function isJson(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return type.split(";")[0]?.trim().toLowerCase() === "application/json";
}

async function handle(request: Request): Promise<Response> {
  if (!isJson(request)) return refuse("wrong-type");

  const body = await readJsonBody(request, CONTACT_LIMITS.bodyBytes);
  if (!body.ok) {
    return body.code === "too-large"
      ? refuse("too-large")
      : refuse("invalid", body.code, {});
  }

  const input = parseContact(body.value);
  if (!input.ok) {
    const names = Object.keys(input.fields).join(",");
    return refuse("invalid", names || "shape", input.fields);
  }

  const env = readContactEnv();
  if (!env.ok) {
    return refuse("not-configured", `${env.code} ${env.names.join(",")}`);
  }

  const check = await verifyTurnstile({
    token: input.value.token,
    id: input.value.id,
    secret: env.value.turnstileSecret,
    isProduction: env.value.isProduction,
  });
  if (check === "failed") return refuse("check-failed");
  if (check === "expired") return refuse("check-expired");
  if (check === "unavailable") return refuse("check-unavailable");
  if (check === "misconfigured") {
    return refuse("not-configured", "refused TURNSTILE_SECRET_KEY");
  }

  const mail = await sendContactMail({
    message: input.value,
    fromEmail: env.value.fromEmail,
    toEmail: env.value.toEmail,
    client: createMailClient(env.value.resendApiKey),
  });
  return mail.ok ? sent() : refuse(mail.code);
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await handle(request);
  } catch {
    // Nothing above is meant to throw. If something does, the send was not
    // confirmed, so the answer says so.
    return refuse("send-failed", "unexpected");
  }
}
