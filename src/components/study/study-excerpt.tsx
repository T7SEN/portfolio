import { cx, HAIRLINE } from "@/components/site/class-names";
import { DashedBox } from "@/components/site/dashed-box";
import type { FullStudy } from "@/content/types";

import { DotJoined } from "./dot-joined";

type StudyExcerptProps = {
  excerpt: FullStudy["excerpt"];
};

// A short excerpt of the real code in a raised panel, headed by its language
// and the file it comes from, with its caption under the panel. Until it is
// taken from the repo, its place is a dashed box holding the marker
// (REQ-CNT-05). The panel and its caption rise into view as one block below
// the first screen (REQ-MOT-05). Code and its path read left to right on a
// right-to-left page too (REQ-I18N-02).
export function StudyExcerpt({ excerpt }: StudyExcerptProps) {
  if (typeof excerpt === "string") return <DashedBox>{excerpt}</DashedBox>;

  return (
    <figure data-reveal="">
      <div
        className={cx("overflow-hidden rounded-2xl border bg-raised", HAIRLINE)}
      >
        <p
          className={cx(
            "border-b px-5 py-3 font-mono text-xs text-muted",
            HAIRLINE,
          )}
        >
          <DotJoined
            parts={[
              excerpt.language,
              <span key="path" dir="ltr" className="wrap-anywhere">
                {excerpt.path}
              </span>,
            ]}
          />
        </p>
        {/* It takes focus, so a keyboard can scroll a line wider than the
            panel (WCAG 2.1.1), named by its file. The ring is drawn inside
            it, since the panel clips whatever lies outside. */}
        <pre
          tabIndex={0}
          role="region"
          aria-label={excerpt.path}
          dir="ltr"
          className="overflow-x-auto rounded-ee-2xl rounded-es-2xl px-5 py-4 font-mono text-sm leading-[1.6] text-text focus-visible:-outline-offset-2"
        >
          <code>{excerpt.code}</code>
        </pre>
      </div>
      <figcaption className="mt-3 text-sm text-muted">
        {excerpt.caption}
      </figcaption>
    </figure>
  );
}
