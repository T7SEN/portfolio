// Reads a request's body with a byte limit (REQ-FORM-06). The stream is
// counted as it arrives and cancelled at the cap, so an oversized body is
// never held or parsed. Content-Length is not read at all: it can be missing
// or false, and the count is what holds.

export type BodyFailure =
  "too-large" | "empty" | "unreadable" | "not-utf8" | "not-json";

export type BodyResult =
  { ok: true; value: unknown } | { ok: false; code: BodyFailure };

export async function readJsonBody(
  request: { readonly body: ReadableStream<Uint8Array> | null },
  maxBytes: number,
): Promise<BodyResult> {
  const stream = request.body;
  if (!stream) return { ok: false, code: "empty" };

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        // Tells the sender to stop; a cancel that fails changes nothing.
        await reader.cancel().catch(() => undefined);
        return { ok: false, code: "too-large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, code: "unreadable" };
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return { ok: false, code: "empty" };

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, code: "not-utf8" };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, code: "not-json" };
  }
}
