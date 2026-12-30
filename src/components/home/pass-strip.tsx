import type { CSSProperties } from "react";

import { cx } from "@/components/site/class-names";
import { FACE_CORNERS, type FaceCorner } from "@/components/story/pass-face";
import { passNumber, passPosition, passViewer } from "@/content/passes";
import { PASSES, type PassId } from "@/engine/story";

import { PassPicture } from "./pass-picture";
import type { StripPlace } from "./pass-strips";

type PassStripProps = {
  pass: PassId;
  place: StripPlace;
  isOpen: boolean;
  /** The field draws this pass in the strip (pass-viewer.tsx). */
  isLive: boolean;
  /** The field draws the strips beside it, but this pass only as a picture. */
  isAmongLive: boolean;
  isNear: boolean;
  /** The pass's words in the panel, which the strip shows. */
  wordsId: string;
  /** The line that says what the picture shows, for assistive technology. */
  showsId: string;
  /** Opens or closes the strip; none before the page's script runs. */
  onPress?: () => void;
};

const CORNER_PLACES: Record<FaceCorner, string> = {
  "top-start": "top-0 start-0",
  "top-end": "top-0 end-0",
  "bottom-end": "bottom-0 end-0",
  "bottom-start": "bottom-0 start-0",
};

// One strip of the making-of's frame. Its face is a window onto the field,
// which draws the pass inside the four empty marks in its corners
// (pass-face.ts), under a cover: the strip's own ground, the pass's name on
// it, and the pass's picture over both. A strip drawn live has no cover at
// all, so the particles are seen going in, and the cover is back at once when
// the live pass is gone (calm, another tier, a lost device). A strip that
// keeps its picture beside live ones shows the field too, until the mark has
// formed: its cover comes in only then, over the mark it is a picture of, and
// is gone again before the field lets the mark go (mark-hold.ts). The number
// stays over either. The button is the whole strip.
export function PassStrip({
  pass,
  place,
  isOpen,
  isLive,
  isAmongLive,
  isNear,
  wordsId,
  showsId,
  onPress,
}: PassStripProps) {
  const copy = passViewer.passes[pass];
  return (
    <li
      data-pass-strip={pass}
      data-live={isLive ? "" : undefined}
      style={{ "--at": place.at, "--wide": place.width } as CSSProperties}
      className={cx(
        "group/strip absolute inset-y-0 [inset-inline-start:var(--at)] w-(--wide)",
        "transition-[inset-inline-start,width] duration-(--open-ms) ease-(--open-ease) motion-reduce:transition-none calm:transition-none",
      )}
    >
      {onPress !== undefined && (
        <button
          type="button"
          aria-label={`${passPosition(pass)}: ${copy.title}`}
          aria-expanded={isOpen}
          aria-controls={wordsId}
          aria-describedby={showsId}
          onClick={onPress}
          className="peer absolute inset-0 z-10 cursor-pointer touch-manipulation -outline-offset-4"
        />
      )}
      {/* What the strip shows, read in the static HTML and then with its
          button, which still finds it hidden. */}
      <span id={showsId} hidden={onPress !== undefined} className="sr-only">
        {copy.shows}
      </span>
      <span
        data-pass-face={pass}
        data-live={isLive ? "" : undefined}
        className="absolute inset-0 overflow-hidden"
      >
        <span
          aria-hidden="true"
          data-part="pass-cover"
          className={cx(
            "absolute inset-0 bg-surface",
            // A fade still running would otherwise go on to its end.
            !isLive && !isAmongLive && "transition-none",
            isLive && "opacity-0 transition-opacity duration-300",
            isAmongLive &&
              "opacity-0 transition-opacity duration-150 group-data-[drawn=in]/viewer:opacity-100 group-data-[drawn=in]/viewer:duration-300",
            "print:opacity-100!",
          )}
        >
          <span className="absolute inset-0 flex items-end justify-center pb-3 font-mono text-xs leading-none text-muted">
            <span className="[writing-mode:vertical-rl]">{copy.title}</span>
          </span>
          <PassPicture pass={pass} isNear={isNear} />
        </span>
        {FACE_CORNERS.map((corner) => (
          <span
            key={corner}
            data-corner={corner}
            className={cx("absolute size-0", CORNER_PLACES[corner])}
          />
        ))}
      </span>
      {pass !== PASSES[0] && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 start-0 w-px bg-glow/40"
        />
      )}
      <span
        aria-hidden="true"
        className={cx(
          "pointer-events-none absolute start-2.5 top-2.5 rounded-md bg-void/86 px-1.5 py-1 font-mono text-xs leading-[1.4] transition-colors peer-hover:text-glow motion-reduce:transition-none",
          isOpen ? "text-glow" : "text-text",
        )}
      >
        {passNumber(pass)}
      </span>
      {!isLive && (
        <span
          data-part="pass-still-tag"
          className="pointer-events-none absolute inset-0 hidden items-end justify-end p-2 font-mono text-xs leading-none tracking-[0.08em] text-muted uppercase group-data-[drawn=in]/viewer:flex"
        >
          <span className="rounded-md bg-void/86 px-1.25 py-1.75 [writing-mode:vertical-rl]">
            {passViewer.still.strip}
          </span>
        </span>
      )}
    </li>
  );
}
