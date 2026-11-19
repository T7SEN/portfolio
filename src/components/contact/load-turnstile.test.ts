import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  requestTurnstile,
  resetTurnstileForTests,
  TURNSTILE_LOAD_LIMIT_MS,
  TURNSTILE_SRC,
  type TurnstileApi,
} from "./load-turnstile";

// "After first content" as the test drives it: the callback waits here until
// the test says the page's content is on screen.
const firstContent = vi.hoisted(() => {
  const waiting = new Set<() => void>();
  return {
    waiting,
    arrive() {
      for (const run of [...waiting]) {
        waiting.delete(run);
        run();
      }
    },
  };
});

vi.mock("@/components/engine/after-first-content", () => ({
  afterFirstContent(run: () => void) {
    firstContent.waiting.add(run);
    return () => {
      firstContent.waiting.delete(run);
    };
  },
}));

const api: TurnstileApi = {
  render: () => "widget",
  reset: () => undefined,
  remove: () => undefined,
};

function scripts() {
  return [...document.querySelectorAll<HTMLScriptElement>("script")].filter(
    (script) => script.src === TURNSTILE_SRC,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  resetTurnstileForTests();
  firstContent.waiting.clear();
  for (const script of scripts()) script.remove();
  delete window.turnstile;
  vi.useRealTimers();
});

describe("the security check's script", () => {
  it("REQ-PERF-04 is added only after first content, from Cloudflare's host with explicit rendering", async () => {
    const lease = requestTurnstile();
    expect(scripts()).toHaveLength(0);

    firstContent.arrive();
    expect(scripts()).toHaveLength(1);
    expect(TURNSTILE_SRC).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    );

    window.turnstile = api;
    scripts()[0]?.dispatchEvent(new Event("load"));
    await expect(lease.ready).resolves.toBe(api);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("REQ-PERF-04 one script however many forms ask", async () => {
    const first = requestTurnstile();
    const second = requestTurnstile();
    firstContent.arrive();
    expect(scripts()).toHaveLength(1);

    window.turnstile = api;
    scripts()[0]?.dispatchEvent(new Event("load"));
    await expect(first.ready).resolves.toBe(api);
    await expect(second.ready).resolves.toBe(api);

    // A form mounted later uses the script already there.
    const third = requestTurnstile();
    firstContent.arrive();
    await expect(third.ready).resolves.toBe(api);
    expect(scripts()).toHaveLength(1);
  });

  it("REQ-PERF-04 a page left before first content never gets the script", () => {
    const lease = requestTurnstile();
    lease.release();
    lease.release();
    firstContent.arrive();
    expect(scripts()).toHaveLength(0);
    expect(firstContent.waiting.size).toBe(0);
  });

  it("REQ-FORM-04 M7 a script that fails to load rejects, is removed, and a later form tries again", async () => {
    const lease = requestTurnstile();
    firstContent.arrive();
    scripts()[0]?.dispatchEvent(new Event("error"));
    await expect(lease.ready).rejects.toThrow();
    expect(scripts()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    lease.release();

    requestTurnstile();
    firstContent.arrive();
    expect(scripts()).toHaveLength(1);
  });

  it("REQ-FORM-04 M7 a script that never loads within the limit rejects", async () => {
    const lease = requestTurnstile();
    const outcome = lease.ready.then(
      () => "loaded",
      () => "blocked",
    );
    firstContent.arrive();
    await vi.advanceTimersByTimeAsync(TURNSTILE_LOAD_LIMIT_MS - 1);
    expect(scripts()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toBe("blocked");
    expect(scripts()).toHaveLength(0);
  });

  it("REQ-FORM-04 M7 a script that loads without its API counts as blocked", async () => {
    const lease = requestTurnstile();
    firstContent.arrive();
    scripts()[0]?.dispatchEvent(new Event("load"));
    await expect(lease.ready).rejects.toThrow();
  });
});
