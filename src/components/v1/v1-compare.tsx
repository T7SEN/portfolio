import { cx, Label, Panel, RULE } from "@/components/site";
import type { V1Copy, V1Side } from "@/content/v1";

type V1CompareProps = {
  compare: V1Copy["compare"];
};

type SideProps = {
  side: V1Side;
  figure: V1Copy["compare"]["figure"];
  isNow: boolean;
};

// One side: what the site is, in short facts, then its one figure at the
// foot, so the two figures sit level across the pair.
function Side({ side, figure, isNow }: SideProps) {
  return (
    <Panel className="flex min-w-0 flex-1 flex-col gap-4 wrap-anywhere">
      <div className="flex flex-col gap-2.5">
        <Label parts={side.label} tone={isNow ? "glow" : "muted"} />
        <h3 className="text-[1.375rem] leading-snug font-semibold">
          {side.title}
        </h3>
      </div>
      <ul className="flex list-disc flex-col gap-2 ps-5 text-base text-muted marker:text-violet">
        {side.facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      <dl className={cx("mt-auto flex flex-col gap-1 border-t pt-4", RULE)}>
        <dt className="order-2 text-[0.9375rem] text-muted">{figure.label}</dt>
        <dd
          className={cx(
            "order-1 font-display text-[1.875rem] leading-tight font-bold",
            isNow ? "text-glow" : "text-text",
          )}
        >
          {`${side.kilobytes} ${figure.unit}`}
        </dd>
      </dl>
    </Panel>
  );
}

/**
 * v1 beside this site, in facts and one measured pair (REQ-CNT-09). Side by
 * side from 768 px, one over the other on a phone.
 */
export function V1Compare({ compare }: V1CompareProps) {
  return (
    <>
      <ul className="grid gap-5 md:grid-cols-2">
        {[compare.before, compare.after].map((side) => (
          <li key={side.title} data-reveal="" className="flex">
            <Side
              side={side}
              figure={compare.figure}
              isNow={side === compare.after}
            />
          </li>
        ))}
      </ul>
      <p className="max-w-measure text-sm text-muted">{compare.figure.note}</p>
    </>
  );
}
