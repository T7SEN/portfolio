import { shareCards } from "@/content/share-cards";
import { CARD_SIZE, CARD_TYPE, shareCardImage } from "@/lib/share-card";

const card = shareCards["/privacy"];

export const alt = card.alt;
export const size = CARD_SIZE;
export const contentType = CARD_TYPE;

export default function Image() {
  return shareCardImage(card);
}
