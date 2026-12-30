"use client";

import { useEffect, useRef, useState } from "react";

import { cx } from "@/components/site/class-names";
import type { PassId } from "@/engine/story";

import { PASS_STILLS } from "./pass-stills";

type PassPictureProps = {
  pass: PassId;
  /**
   * The section is coming (pass-viewer.tsx): the picture is fetched and
   * decoded now, well before its strip reaches the screen.
   */
  isNear: boolean;
};

/**
 * waiting: the page's script runs and the picture is not here yet, so its
 * strip shows its ground and its name. shown: decoded, so it comes in whole.
 */
type PictureState = "static" | "waiting" | "shown" | "failed";

/**
 * A pass's picture in its strip. It stands on the whole frame, not on the
 * strip, at the place its mark has in the frame, so the strip is a window
 * onto it and opens over it (pass-strips.ts). It is in the static HTML and
 * loads lazily there; once the page's script runs, it is fetched as the
 * section comes near, and shown only when it has been decoded, never half
 * painted. One that fails leaves the strip's own ground and name.
 */
export function PassPicture({ pass, isNear }: PassPictureProps) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<PictureState>("static");

  useEffect(() => {
    const image = ref.current;
    if (image === null) return;
    let isGone = false;
    const settle = (next: PictureState) => {
      if (!isGone) setState(next);
    };
    const onLoad = () => {
      // A browser that cannot decode ahead of a paint shows it as it is.
      const decoded = image.decode?.() ?? Promise.resolve();
      decoded.then(
        () => settle("shown"),
        () => settle(image.naturalWidth > 0 ? "shown" : "failed"),
      );
    };
    const onError = () => settle("failed");
    image.addEventListener("load", onLoad);
    image.addEventListener("error", onError);
    // One that loaded or failed before this script ran sent its event to
    // nobody.
    if (!image.complete) settle("waiting");
    else if (image.naturalWidth > 0) onLoad();
    else if (image.currentSrc !== "") onError();
    else settle("waiting");
    return () => {
      isGone = true;
      image.removeEventListener("load", onLoad);
      image.removeEventListener("error", onError);
    };
  }, []);

  if (state === "failed") return null;

  return (
    <picture>
      {/* A plain img: the site uses no image optimisation service. */}
      <img
        ref={ref}
        data-part="pass-picture"
        data-state={state}
        src={PASS_STILLS[pass]}
        alt=""
        decoding="async"
        loading={isNear ? "eager" : "lazy"}
        className={cx(
          "absolute inset-y-0 [inset-inline-start:calc(-1*var(--at))] h-[100cqh] w-[100cqw] max-w-none object-cover",
          "[transition:inset-inline-start_var(--open-ms)_var(--open-ease),opacity_200ms_ease-out] motion-reduce:transition-none calm:transition-none",
          state === "waiting" && "opacity-0",
        )}
      />
    </picture>
  );
}
