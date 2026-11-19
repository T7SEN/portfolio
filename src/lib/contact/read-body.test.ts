// @vitest-environment node
import { describe, expect, test } from "vitest";

import { readJsonBody } from "./read-body";

const CAP = 64;
const encoder = new TextEncoder();

// A body of chunks that records how far it was read and whether it was
// cancelled. It never ends by itself when endless is set.
function streamOf(chunks: Uint8Array[], endless = false) {
  const state = { pulled: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[state.pulled];
        if (chunk) {
          state.pulled += 1;
          controller.enqueue(chunk);
        } else if (endless) {
          state.pulled += 1;
          controller.enqueue(new Uint8Array(16));
        } else {
          controller.close();
        }
      },
      cancel() {
        state.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { body, state };
}

function textBody(text: string) {
  return streamOf([encoder.encode(text)]).body;
}

describe("readJsonBody", () => {
  test("REQ-FORM-06 reads a JSON body under the cap", async () => {
    const { body } = streamOf([
      encoder.encode('{"a":'),
      encoder.encode('"café"}'),
    ]);
    expect(await readJsonBody({ body }, CAP)).toEqual({
      ok: true,
      value: { a: "café" },
    });
  });

  test("REQ-FORM-06 a body of exactly the cap is read, one byte more is not", async () => {
    const exact = `"${"a".repeat(CAP - 2)}"`;
    expect(await readJsonBody({ body: textBody(exact) }, CAP)).toEqual({
      ok: true,
      value: "a".repeat(CAP - 2),
    });
    const over = `"${"a".repeat(CAP - 1)}"`;
    expect(await readJsonBody({ body: textBody(over) }, CAP)).toEqual({
      ok: false,
      code: "too-large",
    });
  });

  test("REQ-FORM-06 stops at the cap with no Content-Length and with a false one", async () => {
    // No Content-Length: a stream that would never end is cut off.
    const endless = streamOf([], true);
    expect(await readJsonBody({ body: endless.body }, CAP)).toEqual({
      ok: false,
      code: "too-large",
    });
    expect(endless.state.cancelled).toBe(true);
    // Read stopped at the first chunk past the cap, not at the stream's end.
    expect(endless.state.pulled).toBe(CAP / 16 + 1);

    // A false Content-Length: the header says 2 bytes, the body holds more.
    const big = encoder.encode(`"${"a".repeat(CAP * 4)}"`);
    const lying = new Request("https://t7sen.com/api/contact", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "2" },
      body: big,
    });
    expect(await readJsonBody(lying, CAP)).toEqual({
      ok: false,
      code: "too-large",
    });

    // A Content-Length far over the cap on a small body changes nothing.
    const { body } = streamOf([encoder.encode('{"ok":1}')]);
    const request = {
      body,
      headers: new Headers({ "content-length": "999999999" }),
    };
    expect(await readJsonBody(request, CAP)).toEqual({
      ok: true,
      value: { ok: 1 },
    });
  });

  test("REQ-FORM-06 a chunk larger than the cap is refused without being kept", async () => {
    const { body, state } = streamOf([
      new Uint8Array(CAP * 100),
      encoder.encode("never read"),
    ]);
    expect(await readJsonBody({ body }, CAP)).toEqual({
      ok: false,
      code: "too-large",
    });
    expect(state.pulled).toBe(1);
    expect(state.cancelled).toBe(true);
  });

  test("REQ-FORM-04 no body and an empty body are their own failure", async () => {
    expect(await readJsonBody({ body: null }, CAP)).toEqual({
      ok: false,
      code: "empty",
    });
    expect(await readJsonBody({ body: streamOf([]).body }, CAP)).toEqual({
      ok: false,
      code: "empty",
    });
  });

  test("REQ-FORM-04 bytes that are not UTF-8 are their own failure", async () => {
    const { body } = streamOf([new Uint8Array([0x22, 0xff, 0xfe, 0x22])]);
    expect(await readJsonBody({ body }, CAP)).toEqual({
      ok: false,
      code: "not-utf8",
    });
  });

  test("REQ-FORM-04 text that is not JSON is its own failure", async () => {
    for (const text of ["name=Ada&message=Hi", '{"a":', "<xml/>"]) {
      expect(await readJsonBody({ body: textBody(text) }, CAP)).toEqual({
        ok: false,
        code: "not-json",
      });
    }
  });

  test("REQ-FORM-04 a stream that breaks is its own failure", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("connection reset"));
      },
    });
    expect(await readJsonBody({ body }, CAP)).toEqual({
      ok: false,
      code: "unreadable",
    });
  });
});
