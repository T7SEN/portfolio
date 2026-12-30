import type { ReactNode } from "react";

import { BAR_NUMBER_ATTRIBUTE } from "@/components/site/bar-marks";
import { cx, RULE } from "@/components/site/class-names";
import { story } from "@/content/story";
import type { ChapterId } from "@/engine/types";

type HomeSectionProps = {
  /** The section's id, the fragment other links can target. */
  id: string;
  /** Makes the section a chapter of the scroll story (REQ-SCR-01). */
  chapter: ChapterId;
  /**
   * The section's name when it has no heading of its own to name it; by
   * default the chapter's h2, whose id is the section's id plus "-heading".
   */
  name?: string;
  /**
   * The chapter holds its screen still while the scroll runs on (the field
   * chapter), so the scroll rail stays out of it (D-228).
   */
  hold?: boolean;
  /** Classes on the section, such as the chapter's scroll room. */
  className?: string;
  children: ReactNode;
};

// A chapter of the home page after the hero. A hairline rule across the
// whole window opens it; the hero has none above it, and the footer draws
// its own after the last chapter. No focus ring round the whole chapter:
// the palette's home rows make a chapter focusable for their one move and
// take focus there (palette-dialog.tsx), as the skip link does with main.
// The scroll rail marks each chapter by its label's name and takes the
// field's glow over every chapter but About, whose page is for reading
// (D-228), and the bar by its label's number and name. A link to a chapter
// brings its top to the screen's own top: the room it keeps over its first
// line, or its held screen's own padding, clears the bar.
export function HomeSection({
  id,
  chapter,
  name,
  hold = false,
  className,
  children,
}: HomeSectionProps) {
  return (
    <section
      id={id}
      aria-label={name}
      aria-labelledby={name === undefined ? `${id}-heading` : undefined}
      data-chapter={chapter}
      data-rail-part={
        chapter === "hero" ? undefined : story.labels[chapter].name
      }
      {...{
        [BAR_NUMBER_ATTRIBUTE]:
          chapter === "hero" ? undefined : story.labels[chapter].number,
      }}
      data-rail-tone={chapter === "about" ? undefined : "field"}
      data-rail-hold={hold ? "" : undefined}
      className={cx(
        "scroll-mt-[calc(-1*var(--bar-room))] border-t focus:outline-none",
        RULE,
        className,
      )}
    >
      {children}
    </section>
  );
}
