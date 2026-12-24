"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";

// File imports, not the site barrel, so this island ships only what it draws.
import { ArrowIcon } from "@/components/site/arrow-icon";
import { cx } from "@/components/site/class-names";
import { PILL_ARROW } from "@/components/site/hover";
import { PillButton } from "@/components/site/pill";
import { contactFormCopy } from "@/content/contact-form";
import { CONTACT_LIMITS } from "@/lib/contact/contact-shape";

import { MessageField, RolePills, TextField } from "./contact-fields";
import {
  createContactFormSession,
  VISIBLE_FIELDS,
  type VisibleField,
} from "./contact-form-session";
import { AddressWords, Failure, Sent } from "./contact-result";
import { readTurnstileSiteKey } from "./site-key";
import { TurnstileWidget } from "./turnstile-widget";

/**
 * With scripts off the form cannot send, since the security check needs
 * script: this rule hides the fields, and the address line beside it takes
 * their place. Inside the form's own noscript, so it applies nowhere else.
 */
export const NOSCRIPT_STYLE = "[data-contact-fields]{display:none}";

const SMALL = "text-[0.8125rem] leading-snug text-muted";

const noSubscription = () => () => {};

type ContactFormProps = {
  /** The security check's site key; read from the build's env by default. */
  siteKey?: string | null;
  /**
   * Shows "Send a message" over the fields, for /contact; the home chapter's
   * own title says it there [T7SEN, 18 Nov 2026].
   */
  withHeading?: boolean;
  className?: string;
};

/**
 * The message form of the home page's last chapter and of /contact. Its
 * fields are in the static HTML; Send works once the island has hydrated.
 * A send shows as sent only on the server's ok, and every other ending has
 * its own words with a way forward (REQ-FORM-04).
 */
export function ContactForm({
  siteKey = readTurnstileSiteKey(),
  withHeading = false,
  className,
}: ContactFormProps) {
  const [session] = useState(() => createContactFormSession());
  const { values, status, widgetResets, settled } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  // The check could not load and left its box empty.
  const [isBoxFree, setIsBoxFree] = useState(false);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const result = useRef<HTMLDivElement>(null);
  // Set by "Send another message", whose button leaves with the sent state.
  const focusFirst = useRef(false);

  // The fields are uncontrolled, so what the browser holds is read in:
  // text typed before hydration, a value it restored, an autofill that
  // fired no event.
  const readFields = useCallback(() => {
    if (form.current === null) return;
    const data = new FormData(form.current);
    for (const field of VISIBLE_FIELDS) {
      const value = data.get(field);
      session.setValue(field, typeof value === "string" ? value : "");
    }
  }, [session]);

  useEffect(() => {
    readFields();
    return () => session.stop();
  }, [readFields, session]);

  // Each press of Send that ends moves focus once: to the first marked
  // field, or to the result.
  useEffect(() => {
    if (settled === 0) return;
    const { status: ended } = session.getSnapshot();
    if (ended.kind === "invalid") {
      const first = VISIBLE_FIELDS.find(
        (field) => ended.fields[field] !== undefined,
      );
      form.current
        ?.querySelector<HTMLElement>(
          `[name="${first}"]:checked, [name="${first}"]`,
        )
        ?.focus();
      return;
    }
    result.current?.focus();
  }, [settled, session]);

  const isSent = status.kind === "sent";
  useEffect(() => {
    if (isSent || !focusFirst.current) return;
    focusFirst.current = false;
    form.current?.querySelector<HTMLElement>('[name="role"]')?.focus();
  }, [isSent]);

  const onToken = useCallback(
    (token: string | null) => session.setToken(token),
    [session],
  );
  const onBlocked = useCallback(
    (isEmpty: boolean) => {
      setIsBoxFree(isEmpty);
      session.setWidgetBlocked();
    },
    [session],
  );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    readFields();
    void session.submit();
  }

  const copy = contactFormCopy;

  // No site key on this copy of the site: no fields that could not send.
  if (siteKey === null) {
    return (
      <div
        role="group"
        aria-label={copy.name}
        data-contact-form="not-configured"
        className={className}
      >
        <Failure code="not-configured" />
      </div>
    );
  }

  const errors = status.kind === "invalid" ? status.fields : {};
  const errorOf = (field: VisibleField) => {
    const code = errors[field];
    return code === undefined ? null : copy.errors[field][code];
  };
  const isPending = status.kind === "pending";
  // Said before any press, so it must move nothing: it takes the empty box.
  const isInBox =
    isBoxFree && status.kind === "failed" && status.code === "widget-blocked";

  return (
    <form
      ref={form}
      aria-label={copy.name}
      noValidate
      onSubmit={onSubmit}
      data-contact-form={status.kind}
      className={cx("@container", className)}
    >
      <noscript>
        <style>{NOSCRIPT_STYLE}</style>
        <p className="max-w-measure text-lead">
          <AddressWords words={copy.noScript} />
        </p>
      </noscript>

      {withHeading && !isSent && (
        <h2 className="mb-6 text-heading text-text">{copy.heading}</h2>
      )}

      {!isSent && (
        <div data-contact-fields="" className="flex flex-col gap-5">
          <RolePills
            id={`${id}role`}
            label={copy.role.label}
            options={copy.role.options}
            defaultValue={values.role}
            error={errorOf("role")}
            onValue={(value) => session.setValue("role", value)}
          />
          <div className="grid gap-6 @md:grid-cols-2 @md:gap-4">
            <TextField
              id={`${id}name`}
              name="name"
              type="text"
              autoComplete="name"
              label={copy.fields.name.label}
              placeholder={copy.fields.name.placeholder}
              maxLength={CONTACT_LIMITS.name}
              defaultValue={values.name}
              error={errorOf("name")}
              onValue={(value) => session.setValue("name", value)}
            />
            <TextField
              id={`${id}email`}
              name="email"
              type="email"
              autoComplete="email"
              label={copy.fields.email.label}
              placeholder={copy.fields.email.placeholder}
              maxLength={CONTACT_LIMITS.email}
              defaultValue={values.email}
              error={errorOf("email")}
              onValue={(value) => session.setValue("email", value)}
            />
          </div>
          <MessageField
            id={`${id}message`}
            label={copy.fields.message.label}
            placeholder={copy.fields.message.placeholder}
            maxLength={CONTACT_LIMITS.message}
            defaultValue={values.message}
            error={errorOf("message")}
            onValue={(value) => session.setValue("message", value)}
          />
          <div>
            {/* The region is in the page before any result, so a result is
                announced when it arrives (WCAG 4.1.3); empty, it takes no
                room. The failure sits above the check and Send. */}
            <div role="status" data-contact-status="">
              {isPending && (
                <span className="sr-only">{copy.send.pending}</span>
              )}
              {status.kind === "failed" && !isInBox && (
                <Failure
                  code={status.code}
                  focusRef={result}
                  className="mb-5"
                />
              )}
              {status.kind === "unknown" && (
                <Failure code="unknown" focusRef={result} className="mb-5" />
              )}
            </div>
            {/* The check and Send share a row where the form is wide enough
                for both, the check at least 300 px; below that Send wraps
                under it [T7SEN, 19 Nov 2026, "B · Compact"]. */}
            <div
              data-contact-send-row=""
              className="flex flex-wrap items-center gap-4"
            >
              <div className="@container min-w-0 flex-[1_1_18.75rem]">
                {/* A check that could not load says so in the room kept for
                    it (TurnstileWidget's box, by the same 300 px rule), so
                    Send stays where it is (REQ-PERF-03). */}
                <div role="status" data-contact-status="check">
                  {isInBox && (
                    <Failure
                      code="widget-blocked"
                      compact
                      focusRef={result}
                      className="flex min-h-[140px] items-center @min-[300px]:min-h-[65px]"
                    />
                  )}
                </div>
                <div hidden={isInBox}>
                  <TurnstileWidget
                    siteKey={siteKey}
                    resets={widgetResets}
                    onToken={onToken}
                    onBlocked={onBlocked}
                  />
                </div>
              </div>
              <PillButton
                type="submit"
                variant="primary"
                size="lg"
                disabled={!hydrated}
                aria-disabled={isPending || undefined}
                className="disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-progress"
              >
                {isPending ? copy.send.pending : copy.send.label}
                {/* Send lifts and glows as every pill does, and its arrow
                    nudges on; disabled before the script runs, it stays put
                    (REQ-MOT-04). */}
                <ArrowIcon
                  direction="forward"
                  className={cx("size-4", PILL_ARROW)}
                />
              </PillButton>
            </div>
            <p className={cx(SMALL, "mt-3")}>
              {`${copy.promise} ${copy.check}`}
            </p>
          </div>
        </div>
      )}

      <div role="status" data-contact-status="sent">
        {isSent && (
          <Sent
            name={status.name}
            email={status.email}
            rippled={status.rippled}
            focusRef={result}
            onAgain={() => {
              focusFirst.current = true;
              session.again();
            }}
          />
        )}
      </div>
    </form>
  );
}
