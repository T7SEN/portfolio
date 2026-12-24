import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import type { ShareCard } from "@/content/share-cards";
import { colors } from "@/tokens/colors";

import { CARD_SIZE, CARD_TYPE } from "./page-metadata";

export { CARD_SIZE, CARD_TYPE };

const PICTURE = { width: 690, height: 630 } as const;

const root = process.cwd();
const geist = "node_modules/geist/dist/fonts";
const [unbounded, sans, mono] = await Promise.all([
  readFile(join(root, "assets/fonts/Unbounded-Bold.ttf")),
  readFile(join(root, geist, "geist-sans/Geist-Regular.ttf")),
  readFile(join(root, geist, "geist-mono/GeistMono-Regular.ttf")),
]);

/** The column's width: the title, the line and the solid ground behind them. */
export const COLUMN = 500;
const PAD = 72;
export const LINE_SIZE = 28;
/** Where the text ends: the ground is solid up to here. */
export const GROUND = PAD + COLUMN;
/** How far the picture takes to come out of that ground. */
const FADE = 130;

/**
 * The title's size. A short one is large, over one or two lines. A longer
 * one, or one long word that cannot break, is set smaller, so it takes three
 * lines at most inside the column. The test measures every title in the font.
 */
export function titleSize(title: string): number {
  const longest = Math.max(...title.split(" ").map((word) => word.length));
  return title.length <= 11 && longest <= 9 ? 80 : 56;
}

export async function shareCardImage(card: ShareCard) {
  const picture = await readFile(join(root, "assets/og", card.picture));
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        backgroundColor: colors.void,
        color: colors.text,
        fontFamily: "Geist",
      }}
    >
      {/* Moved to the end edge by a transform, with no physical offset. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn into the card, not a page */}
      <img
        alt=""
        src={`data:image/png;base64,${picture.toString("base64")}`}
        {...PICTURE}
        style={{
          position: "absolute",
          top: 0,
          transform: `translateX(${CARD_SIZE.width - PICTURE.width}px)`,
        }}
      />
      {/* Solid as far as the column reaches, so no dot sits behind the text. */}
      <div
        style={{
          position: "absolute",
          top: 0,
          width: GROUND + FADE,
          height: CARD_SIZE.height,
          backgroundImage: `linear-gradient(to right, ${colors.void}, ${colors.void} ${(100 * GROUND) / (GROUND + FADE)}%, ${colors.void}00)`,
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: `64px ${PAD}px 58px`,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 15 }}>
          <svg viewBox="0 0 464.22 442.36" width={36} height={34}>
            <polygon
              fill={colors.text}
              points="464.22 0 464.22 7.43 411.18 73.13 186.22 351.77 113.09 442.36 113.09 325.94 186.22 235.35 317.19 73.13 186.22 73.13 186.22 164.38 113.09 254.97 113.09 73.13 0 73.13 0 0 464.22 0"
            />
          </svg>
          <span
            style={{
              fontFamily: "Unbounded",
              fontSize: 24,
              letterSpacing: "0.04em",
            }}
          >
            T7SEN
          </span>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span
            style={{
              fontFamily: "Geist Mono",
              fontSize: 19,
              letterSpacing: "0.14em",
              color: colors.glow,
              textTransform: "uppercase",
            }}
          >
            {card.label.join(" · ")}
          </span>
          <span
            style={{
              marginTop: 24,
              maxWidth: COLUMN,
              fontFamily: "Unbounded",
              fontSize: titleSize(card.title),
              lineHeight: 1.05,
              letterSpacing: "-0.02em",
              textWrap: "balance",
            }}
          >
            {card.title}
          </span>
          <span
            style={{
              marginTop: 24,
              maxWidth: COLUMN,
              fontSize: LINE_SIZE,
              textWrap: "balance",
              color: colors.muted,
            }}
          >
            {card.line}
          </span>
        </div>
        <span
          style={{
            fontFamily: "Geist Mono",
            fontSize: 20,
            color: colors.muted,
          }}
        >
          {card.address}
        </span>
      </div>
    </div>,
    {
      ...CARD_SIZE,
      fonts: [
        { name: "Unbounded", data: unbounded, weight: 700, style: "normal" },
        { name: "Geist", data: sans, weight: 400, style: "normal" },
        { name: "Geist Mono", data: mono, weight: 400, style: "normal" },
      ],
    },
  );
}
