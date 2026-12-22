import { cx, Label, Panel } from "@/components/site";
import { CARD_LIFT, CARD_MOTION } from "@/components/site/hover";
import type { Offer } from "@/content/services";

type OfferCardsProps = {
  offers: readonly Offer[];
  /** The mono label on every card ("Headline offer"). */
  label: string;
  className?: string;
};

// The two headline offers as framed cards, side by side from 768 px
// (REQ-CNT-11). Each rises into view once below the first screen
// (REQ-MOT-05), marked on its list item rather than the card, so the
// reveal's transform never meets the card's own hover lift: 3 px and a glow
// border under a pointer (REQ-MOT-04). The cards are not links, so focus and
// a press do nothing.
export function OfferCards({ offers, label, className }: OfferCardsProps) {
  return (
    <ul className={cx("grid gap-5 md:grid-cols-2", className)}>
      {offers.map((offer) => (
        <li key={offer.title} data-reveal="" className="flex">
          <Panel
            className={cx(
              "flex flex-1 flex-col gap-2.5",
              CARD_MOTION,
              CARD_LIFT,
            )}
          >
            <Label parts={[label]} tone="glow" />
            <h3 className="text-[1.375rem] leading-snug font-semibold">
              {offer.title}
            </h3>
            <p className="text-base leading-relaxed text-muted">
              {offer.description}
            </p>
          </Panel>
        </li>
      ))}
    </ul>
  );
}
