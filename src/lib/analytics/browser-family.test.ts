import { describe, expect, it } from "vitest";

import { browserFamily, currentBrowserFamily } from "./browser-family";

const BROWSER_STRINGS: [string, string, ReturnType<typeof browserFamily>][] = [
  [
    "Chrome on Windows",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
    "chromium",
  ],
  [
    "Edge on Windows",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0",
    "chromium",
  ],
  [
    "Chrome on Android",
    "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
    "chromium",
  ],
  [
    "Chromium on Linux",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/158.0.0.0 Safari/537.36",
    "chromium",
  ],
  [
    "Firefox on Windows",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0",
    "firefox",
  ],
  [
    "Firefox on Android",
    "Mozilla/5.0 (Android 16; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0",
    "firefox",
  ],
  [
    "Safari on a Mac",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    "safari",
  ],
  [
    "Safari on an iPhone",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
    "safari",
  ],
  [
    "Chrome on an iPhone, which is WebKit",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/158.0.0.0 Mobile/15E148 Safari/604.1",
    "safari",
  ],
  [
    "Firefox on an iPad, which is WebKit",
    "Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/145.0 Mobile/15E148 Safari/605.1.15",
    "safari",
  ],
  [
    "an old Android browser",
    "Mozilla/5.0 (Linux; U; Android 4.0.3; en-gb) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30",
    "other",
  ],
  ["a command line client", "curl/8.11.0", "other"],
  ["an empty string", "", "other"],
];

describe("browser family", () => {
  it.each(BROWSER_STRINGS)(
    "REQ-ENG-10 reads %s as its engine family",
    (_name, userAgent, family) => {
      expect(browserFamily(userAgent)).toBe(family);
    },
  );

  it("REQ-ENG-10 gives one of four fixed words and never a part of the user agent", () => {
    const families = new Set(["chromium", "firefox", "safari", "other"]);
    for (const [, userAgent] of BROWSER_STRINGS) {
      expect(families.has(browserFamily(userAgent))).toBe(true);
    }
    expect(browserFamily("ANGLE (NVIDIA GeForce RTX 5090 Direct3D11)")).toBe(
      "other",
    );
  });

  it("REQ-ENG-10 a value that is not a string counts as other", () => {
    expect(browserFamily(undefined as unknown as string)).toBe("other");
    expect(browserFamily(42 as unknown as string)).toBe("other");
  });

  it("REQ-ENG-10 reads the given navigator, and a navigator that throws counts as other", () => {
    expect(
      currentBrowserFamily({
        userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Firefox/145.0",
      }),
    ).toBe("firefox");
    const broken = Object.defineProperty({}, "userAgent", {
      get() {
        throw new Error("blocked");
      },
    }) as Pick<Navigator, "userAgent">;
    expect(currentBrowserFamily(broken)).toBe("other");
  });
});
