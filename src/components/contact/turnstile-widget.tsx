"use client";

import { useEffect, useRef } from "react";

import {
  requestTurnstile,
  type TurnstileApi,
  type TurnstileSize,
} from "./load-turnstile";

/** The narrowest box the flexible widget fits; below it the compact one. */
export const FLEXIBLE_MIN_PX = 300;

/**
 * How near the screen the widget's box must come before Cloudflare's script
 * is asked for: a screen's height above or below. On the home page the form
 * is in the last chapter, so the script never shares the first seconds with
 * the engine's download [T7SEN, 18 Nov 2026] (D-199).
 */
export const NEAR_MARGIN = "100% 0px";

type TurnstileWidgetProps = {
  siteKey: string;
  /** A change asks the widget to start again: a token is single use. */
  resets: number;
  /** A fresh token, or null when the one held has run out. */
  onToken: (token: string | null) => void;
  /**
   * The script did not load, or the check cannot run in this browser.
   * isEmpty: nothing of Cloudflare's is in the box, so its room is free.
   */
  onBlocked: (isEmpty: boolean) => void;
};

/**
 * The security check's widget, rendered explicitly once the script is in:
 * dark, and flexible or compact by the width of its own box, measured as it
 * renders. Whether it shows a checkbox is the site key's setting (Managed),
 * not this component's. The box keeps the chosen size's room from the first
 * paint, by the same 300 px rule in CSS, so nothing shifts when the widget
 * arrives (REQ-PERF-03). The script is asked for only once the box comes
 * within NEAR_MARGIN of the screen.
 */
export function TurnstileWidget({
  siteKey,
  resets,
  onToken,
  onBlocked,
}: TurnstileWidgetProps) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const handlers = useRef({ onToken, onBlocked });
  const lastResets = useRef(resets);

  useEffect(() => {
    handlers.current = { onToken, onBlocked };
  }, [onToken, onBlocked]);

  useEffect(() => {
    const container = box.current;
    if (container === null) return;
    let isLive = true;
    let lease: ReturnType<typeof requestTurnstile> | null = null;
    let observer: IntersectionObserver | null = null;

    const begin = () => {
      if (!isLive || lease !== null) return;
      observer?.disconnect();
      observer = null;
      lease = requestTurnstile();
      render(lease);
    };

    const block = () =>
      handlers.current.onBlocked(container.childElementCount === 0);

    const render = ({ ready }: ReturnType<typeof requestTurnstile>) =>
      ready.then(
        (api) => {
          if (!isLive) return;
          const size: TurnstileSize =
            container.clientWidth >= FLEXIBLE_MIN_PX ? "flexible" : "compact";
          container.dataset.size = size;
          let id: string | null | undefined;
          try {
            id = api.render(container, {
              sitekey: siteKey,
              theme: "dark",
              size,
              "response-field": false,
              callback: (token) => handlers.current.onToken(token),
              "expired-callback": () => handlers.current.onToken(null),
              "timeout-callback": () => handlers.current.onToken(null),
              "error-callback": () => {
                block();
                return true;
              },
              "unsupported-callback": block,
            });
          } catch {
            id = null;
          }
          if (typeof id !== "string") {
            block();
            return;
          }
          widget.current = { api, id };
        },
        () => {
          if (isLive) block();
        },
      );

    if (typeof IntersectionObserver === "undefined") {
      begin();
    } else {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) begin();
        },
        { rootMargin: NEAR_MARGIN },
      );
      observer.observe(container);
    }

    return () => {
      isLive = false;
      observer?.disconnect();
      observer = null;
      const current = widget.current;
      widget.current = null;
      if (current !== null) {
        try {
          current.api.remove(current.id);
        } catch {
          // The script's own state is gone with the page; nothing to remove.
        }
      }
      lease?.release();
    };
  }, [siteKey]);

  useEffect(() => {
    if (lastResets.current === resets) return;
    lastResets.current = resets;
    const current = widget.current;
    if (current === null) return;
    try {
      current.api.reset(current.id);
    } catch {
      handlers.current.onBlocked(false);
    }
  }, [resets]);

  return (
    <div className="@container">
      <div
        ref={box}
        data-turnstile=""
        className="h-[140px] w-[150px] @min-[300px]:h-[65px] @min-[300px]:w-full"
      />
    </div>
  );
}
