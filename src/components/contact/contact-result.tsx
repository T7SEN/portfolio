import type { Ref } from "react";

import { cx, LINK_HOVER } from "@/components/site/class-names";
import { LINK_PRESS } from "@/components/site/hover";
import { PillButton } from "@/components/site/pill";
import { LinkWords } from "@/components/site/text-link";
import { contactFormCopy } from "@/content/contact-form";
import { site } from "@/content/site";
import { REPLAY_BLOCK_CLASS } from "@/lib/analytics/load-analytics";
import type { ContactCode } from "@/lib/contact/contact-shape";

const MAILTO = `mailto:${site.email}`;

/**
 * Words that name the public address, with the address as a mailto link, so
 * the way forward can be followed and not only read.
 */
export function AddressWords({ words }: { words: string }) {
  const [before, ...rest] = words.split(site.email);
  if (rest.length === 0) return <>{words}</>;

  return (
    <>
      {before}
      <a href={MAILTO} className={cx("text-text", LINK_HOVER, LINK_PRESS)}>
        <LinkWords underlined>{site.email}</LinkWords>
      </a>
      {rest.join(site.email)}
    </>
  );
}

type FailureProps = {
  code: ContactCode;
  /** Takes focus when a press of Send ends here. */
  focusRef?: Ref<HTMLDivElement>;
  /** Small and unframed, to fit the room kept for the security check. */
  compact?: boolean;
  className?: string;
};

/**
 * One failure in words: what happened, in the danger colour, then what the
 * visitor can do. Never a state that reads as sent (REQ-FORM-04).
 */
export function Failure({
  code,
  focusRef,
  compact = false,
  className,
}: FailureProps) {
  const words = contactFormCopy.failures[code];
  const next = words.address ? <AddressWords words={words.next} /> : words.next;

  if (compact) {
    return (
      <div
        ref={focusRef}
        tabIndex={-1}
        data-contact-failure={code}
        className={cx("text-[0.8125rem] leading-tight text-text", className)}
      >
        <p>
          <span className="text-danger">{words.text}</span> {next}
        </p>
      </div>
    );
  }

  return (
    <div
      ref={focusRef}
      tabIndex={-1}
      data-contact-failure={code}
      className={cx(
        "flex flex-col gap-1.5 rounded-xl border border-danger p-4 text-[0.9375rem] leading-relaxed",
        className,
      )}
    >
      <p className="text-danger">{words.text}</p>
      <p className="text-text">{next}</p>
    </div>
  );
}

type SentProps = {
  name: string;
  email: string;
  /** True only when a ripple ran on this device (A14). */
  rippled: boolean;
  onAgain: () => void;
  focusRef?: Ref<HTMLDivElement>;
};

/**
 * The sent state, in the fields' place: centred, a tick in a lavender ring,
 * "Message sent." in the title face [T7SEN, 19 Nov 2026, "the state of C"].
 * It repeats what the visitor typed (the name and the address), and session
 * replays mask inputs but not text, so the whole block is kept out of them
 * (REQ-PRIV-03).
 */
export function Sent({ name, email, rippled, onAgain, focusRef }: SentProps) {
  const { sent } = contactFormCopy;

  return (
    <div
      ref={focusRef}
      tabIndex={-1}
      data-contact-sent=""
      className={cx(
        REPLAY_BLOCK_CLASS,
        "flex flex-col items-center gap-3 py-6 text-center",
      )}
    >
      <span
        aria-hidden="true"
        className="mb-1 grid size-14 place-items-center rounded-full border-[1.5px] border-glow text-glow"
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none">
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <p className="font-display text-heading text-text">{sent.title}</p>
      <p className="max-w-[34ch] wrap-anywhere text-muted">
        {sent.thanks(name, email)}
      </p>
      {rippled && (
        <p className="max-w-[40ch] text-[0.8125rem] leading-snug text-muted">
          {sent.ripple}
        </p>
      )}
      <PillButton onClick={onAgain} className="mt-2">
        {sent.again}
      </PillButton>
    </div>
  );
}
