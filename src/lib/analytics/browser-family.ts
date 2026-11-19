export type BrowserFamily = "chromium" | "firefox" | "safari" | "other";

const IOS_DEVICE = /\b(iPhone|iPad|iPod)\b/;

/**
 * The browser's engine family, read from the user agent alone. It is the
 * only device fact an engine event carries (REQ-ENG-10): four fixed words,
 * never a version, an adapter or a GPU string.
 */
export function browserFamily(userAgent: string): BrowserFamily {
  if (typeof userAgent !== "string" || userAgent === "") return "other";
  // Every browser on iOS runs on WebKit, whatever name it carries, and the
  // renderer's behaviour follows the engine.
  if (IOS_DEVICE.test(userAgent) && /AppleWebKit\//.test(userAgent)) {
    return "safari";
  }
  if (/\bFirefox\//.test(userAgent)) return "firefox";
  // Chrome, Edge, Opera, Samsung Internet and Android's WebView all say
  // Chrome/ or Chromium/, and all of them say Safari/ too, so this comes
  // before the Safari test.
  if (/\b(Chrome|Chromium)\//.test(userAgent)) return "chromium";
  if (
    /AppleWebKit\//.test(userAgent) &&
    /\bSafari\//.test(userAgent) &&
    !/\bAndroid\b/.test(userAgent)
  ) {
    return "safari";
  }
  return "other";
}

export function currentBrowserFamily(
  nav: Pick<Navigator, "userAgent"> | undefined = typeof navigator ===
  "undefined"
    ? undefined
    : navigator,
): BrowserFamily {
  try {
    return browserFamily(nav?.userAgent ?? "");
  } catch {
    return "other";
  }
}
