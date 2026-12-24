import { cx } from "@/components/site/class-names";
import type { ContactRole } from "@/lib/contact/contact-shape";

// The form's fields. Uncontrolled, so text typed before the island hydrates
// is never overwritten; the island reads their values into its session.

// Mono capitals, as the site's other small labels [T7SEN, 19 Nov 2026,
// "B · Compact"].
const LABEL = "font-mono text-xs tracking-[0.08em] text-muted uppercase";

// Darker than the panel, with the control border (edge on surface, 3.37 to
// 1), which marks where the field is. 16 px text, so iOS does not zoom in on
// focus; 48 px tall.
const INPUT =
  "w-full rounded-xl border border-edge bg-void px-4 text-base text-text placeholder:text-muted aria-invalid:border-danger";

const ERROR = "text-sm leading-snug text-danger";

export function errorId(id: string) {
  return `${id}-error`;
}

type FieldProps = {
  id: string;
  label: string;
  placeholder: string;
  maxLength: number;
  defaultValue: string;
  /** The error's words, or null when the field stands. */
  error: string | null;
  onValue: (value: string) => void;
};

type TextFieldProps = FieldProps & {
  name: "name" | "email";
  type: "text" | "email";
  autoComplete: "name" | "email";
};

export function TextField({
  id,
  name,
  type,
  autoComplete,
  label,
  placeholder,
  maxLength,
  defaultValue,
  error,
  onValue,
}: TextFieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        autoCapitalize={type === "email" ? "none" : undefined}
        spellCheck={type === "email" ? false : undefined}
        required
        maxLength={maxLength}
        defaultValue={defaultValue}
        placeholder={placeholder}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId(id) : undefined}
        onChange={(event) => onValue(event.currentTarget.value)}
        className={cx(INPUT, "min-h-12 py-2.5")}
      />
      {error !== null && (
        <p id={errorId(id)} className={ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}

export function MessageField({
  id,
  label,
  placeholder,
  maxLength,
  defaultValue,
  error,
  onValue,
}: FieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <textarea
        id={id}
        name="message"
        rows={5}
        required
        maxLength={maxLength}
        defaultValue={defaultValue}
        placeholder={placeholder}
        aria-invalid={error !== null}
        aria-describedby={error !== null ? errorId(id) : undefined}
        onChange={(event) => onValue(event.currentTarget.value)}
        className={cx(INPUT, "min-h-32 resize-y py-3 leading-relaxed")}
      />
      {error !== null && (
        <p id={errorId(id)} className={ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}

type RolePillsProps = {
  id: string;
  label: string;
  options: readonly { id: ContactRole; label: string }[];
  defaultValue: ContactRole | "";
  error: string | null;
  onValue: (value: ContactRole) => void;
};

/**
 * Who the visitor writes as: real radio inputs in a named group, drawn as one
 * segmented control [T7SEN, 19 Nov 2026, "B · Compact"]. The chosen segment
 * takes the raised fill, the full text colour and a lavender ring, so the
 * choice does not rest on colour alone; a contrast theme, which takes both
 * away, fills it with its own highlight. Options that do not fit one line,
 * with larger text or wider spacing, wrap onto the next (WCAG 1.4.4,
 * 1.4.12), the corners as round as the one line's. Each radio is visually hidden and
 * stays in the Tab order; the focus ring is drawn round its segment. No
 * segment is chosen at first: a send with none goes as Something else.
 */
export function RolePills({
  id,
  label,
  options,
  defaultValue,
  error,
  onValue,
}: RolePillsProps) {
  const legendId = `${id}-legend`;

  return (
    <fieldset
      role="radiogroup"
      aria-labelledby={legendId}
      aria-invalid={error !== null}
      aria-describedby={error !== null ? errorId(id) : undefined}
      className="min-w-0"
    >
      <legend id={legendId} className={cx(LABEL, "mb-2.5")}>
        {label}
      </legend>
      <div className="flex flex-wrap gap-0.5 rounded-[1.6875rem] border border-edge/55 p-1">
        {options.map((option) => (
          <label
            key={option.id}
            className="inline-flex min-h-11 flex-auto cursor-pointer items-center justify-center rounded-full px-2.5 text-center text-sm leading-tight text-muted transition-colors hover:text-text has-checked:bg-raised has-checked:text-text has-checked:shadow-[inset_0_0_0_1px_var(--color-glow)] has-focus-visible:outline-2 has-focus-visible:outline-offset-[3px] @max-[17rem]:px-1.5 @max-[17rem]:text-[0.8125rem] forced-colors:has-checked:bg-[Highlight] forced-colors:has-checked:text-[HighlightText] forced-colors:has-checked:outline-[Highlight] forced-colors:has-checked:forced-color-adjust-none"
          >
            <input
              type="radio"
              name="role"
              value={option.id}
              defaultChecked={defaultValue === option.id}
              onChange={() => onValue(option.id)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
      {error !== null && (
        <p id={errorId(id)} className={cx(ERROR, "mt-2")}>
          {error}
        </p>
      )}
    </fieldset>
  );
}
