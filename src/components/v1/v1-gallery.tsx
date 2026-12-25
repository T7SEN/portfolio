import { cx, HAIRLINE, Label } from "@/components/site";
import type { V1Copy, V1View } from "@/content/v1";

type V1GalleryProps = {
  gallery: V1Copy["gallery"];
};

// A plain img: the site uses no image optimisation service. Its width and
// height hold its place while it loads, and it loads lazily at low priority,
// since every picture sits below the words that open the page. The picture
// element round it changes nothing: Next.js's lint rule asks for one.
function View({ name, view }: { name: string; view: V1View }) {
  return (
    <div className="flex flex-col gap-2">
      <Label as="span" size="xs" parts={[name]} />
      <div
        className={cx(
          "overflow-hidden rounded-2xl border bg-surface",
          HAIRLINE,
        )}
      >
        <picture>
          <img
            src={view.src}
            alt={view.alt}
            width={view.width}
            height={view.height}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            className="block h-auto w-full"
          />
        </picture>
      </div>
    </div>
  );
}

/**
 * Each page of v1 in both its views (REQ-CNT-09). From 640 px the two stand
 * side by side: the columns share the width in the pictures' own proportions,
 * 1600 by 1125 and 750 by 1624, with a hair more for the phone's borders, so
 * both frames come out the same height. On a phone the desktop view takes the
 * width and the phone view stands under it, narrower than the screen, so the
 * two are not taken for one size, and never wider than its column, so large
 * text adds no sideways scroll (REQ-A11Y-01).
 */
export function V1Gallery({ gallery }: V1GalleryProps) {
  return (
    <ul className="flex flex-col gap-14 sm:gap-18">
      {gallery.shots.map((shot) => (
        <li key={shot.id} data-reveal="">
          <figure aria-labelledby={`${shot.id}-shot`}>
            <h3
              id={`${shot.id}-shot`}
              className="text-[1.375rem] leading-snug font-semibold"
            >
              {shot.title}
            </h3>
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-[minmax(0,1.4222fr)_minmax(0,0.464fr)]">
              <View name={gallery.views.desktop} view={shot.desktop} />
              <div className="w-52 max-w-full sm:w-auto">
                <View name={gallery.views.phone} view={shot.phone} />
              </div>
            </div>
            <figcaption className="mt-3 flex flex-col gap-1 text-sm text-muted">
              <span>{shot.caption}</span>
              <span>{shot.leftOut}</span>
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}
