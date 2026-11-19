"use client";

import { useId, useSyncExternalStore } from "react";

import { cx } from "@/components/site/class-names";
import { pillClassName } from "@/components/site/pill";
import { consentCopy, consentStateOf } from "@/content/consent";
import { consentStore } from "@/lib/analytics/consent-store";

type AnalyticsControlProps = {
  className?: string;
};

/**
 * The footer's analytics control (REQ-PRIV-06): the opt-out stays in reach
 * on every page after the card has closed. A switch beside the Sound and
 * Calm pills that says its state in words and turns analytics off or on.
 * Under a do not track signal, or where storage is blocked, the visitor's
 * choice is not the reason analytics are off, so it is a plain line that
 * says why, with nothing to press. Hidden with scripts off: nothing is
 * measured then, and a control could change nothing.
 */
export function AnalyticsControl({ className }: AnalyticsControlProps) {
  const consent = useSyncExternalStore(
    consentStore.subscribe,
    consentStore.getSnapshot,
    consentStore.getServerSnapshot,
  );
  const actionId = useId();
  const state = consentStateOf(consent);
  const { status, action } = consentCopy.footer[state];

  if (action === null) {
    return (
      <p
        data-part="analytics-control"
        data-state={state}
        className={cx(
          "basis-full font-mono text-xs leading-normal tracking-[0.06em] text-muted noscript:hidden",
          className,
        )}
      >
        {status}
      </p>
    );
  }

  const isOn = state === "on";

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-describedby={actionId}
        data-part="analytics-control"
        data-state={state}
        onClick={() => {
          if (isOn) consentStore.optOut();
          else consentStore.optIn();
        }}
        className={cx(
          pillClassName({ variant: "quiet", size: "sm" }),
          "noscript:hidden",
          className,
        )}
      >
        {status}
      </button>
      {/* What a press does, for assistive technology. */}
      <span id={actionId} hidden>
        {action}
      </span>
    </>
  );
}
