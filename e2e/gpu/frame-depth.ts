import type { Page } from "@playwright/test";

import { colors } from "../../src/tokens/colors";

// Gives a captured frame depth for its share card (REQ-SEO-02). Each
// halftone dot of the frame is read once, with its own size and colour, and
// drawn again as a lit bead in space: a shape's beads stand in front of rows
// of darker ones, so it reads as a solid turned towards the title, and the
// dim grid behind it becomes a back wall. The shape is the frame's own: what
// is added is depth, the rows that make a shape's sides, shading and the
// light round it.

type Point = readonly [x: number, y: number];

/** Part of a frame that sits at a depth of its own, in the picture's pixels. */
export type DepthPart = {
  outline: readonly Point[];
  /** How far in front of the frame's plane its dots are. */
  forward: number;
  /** How far back its sides reach. */
  thick: number;
  /**
   * Of a shape's dots, only those at least this bright, 0 to 1, belong to
   * it; the dim grid inside the outline always does.
   */
  from?: number;
};

export type Depth = {
  /** The turn about the upright axis and the tilt, in radians. */
  turn: number;
  tilt: number;
  scale: number;
  /** Moves the drawn shape along the card and down it, in pixels. */
  shift: Point;
  /** How far back a shape's sides reach. */
  thick: number;
  /** A dot brighter than this, 0 to 1, belongs to a shape. */
  lit: number;
  /** How far behind the plane the dim grid stands. */
  wall: number;
  /** The light round the shape, 0 to 1, for each bead. */
  glow: number;
  /** Lifts dim dots, for the one frame whose shape is drawn faintly. */
  gain: number;
  /** Parts at a depth of their own, the front one first. */
  parts: readonly DepthPart[];
  /** Raises the dots inside a circle into a ball. */
  ball: { at: Point; radius: number; height: number } | null;
  /** Spreads small loose pieces, stars and specks, over this much depth. */
  scatter: number;
};

const VIEW_DISTANCE = 1050;

/** The frame's dots drawn in space, as a PNG of the frame's own size. */
export async function drawInDepth(
  page: Page,
  png: Buffer,
  cell: number,
  depth: Depth,
): Promise<Buffer> {
  const drawn = await page.evaluate(
    async ({ data, cell, depth, distance, ground }) => {
      type Rgb = [number, number, number];
      type Dot = { x: number; y: number; peak: number; r: number; rgb: Rgb };
      type Bead = {
        x: number;
        y: number;
        near: number;
        z: number;
        r: number;
        rgb: Rgb;
        kind: "wall" | "side" | "face";
      };

      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const { width, height } = image;
      const context2d = (canvas: OffscreenCanvas) => {
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context === null) throw new Error("No 2D context to draw with");
        return context;
      };
      const source = context2d(new OffscreenCanvas(width, height));
      source.drawImage(image, 0, 0);
      const pixels = source.getImageData(0, 0, width, height).data;
      const channel = (index: number) => pixels[index] ?? 0;
      const light = (x: number, y: number) => {
        const at = (y * width + x) * 4;
        return Math.max(channel(at), channel(at + 1), channel(at + 2));
      };

      // The grid's own corner: the offset at which its points are brightest.
      let corner = { x: 0, y: 0, sum: -1 };
      for (let oy = 0; oy < cell; oy += 1) {
        for (let ox = 0; ox < cell; ox += 1) {
          let sum = 0;
          for (let y = oy; y < height; y += cell) {
            for (let x = ox; x < width; x += cell) sum += light(x, y);
          }
          if (sum > corner.sum) corner = { x: ox, y: oy, sum };
        }
      }

      const dots: Dot[] = [];
      const half = cell >> 1;
      for (let cy = corner.y; cy < height; cy += cell) {
        for (let cx = corner.x; cx < width; cx += cell) {
          const cellPixels: { at: number; light: number }[] = [];
          for (let y = cy - half; y < cy - half + cell; y += 1) {
            for (let x = cx - half; x < cx - half + cell; x += 1) {
              if (x < 0 || y < 0 || x >= width || y >= height) continue;
              cellPixels.push({ at: (y * width + x) * 4, light: light(x, y) });
            }
          }
          const peak = Math.max(...cellPixels.map((pixel) => pixel.light));
          if (peak < 16) continue;
          const core = cellPixels.filter((pixel) => pixel.light > peak * 0.6);
          const weight = core.reduce((sum, pixel) => sum + pixel.light, 0);
          const mean = (offset: number) =>
            core.reduce(
              (sum, pixel) => sum + channel(pixel.at + offset) * pixel.light,
              0,
            ) / weight;
          dots.push({
            x: cx,
            y: cy,
            peak: peak / 255,
            r: Math.min(cell * 0.48, Math.sqrt(core.length / Math.PI)),
            rgb: [mean(0), mean(1), mean(2)],
          });
        }
      }

      const inside = (
        outline: readonly (readonly [number, number])[],
        x: number,
        y: number,
      ) => {
        let isIn = false;
        outline.forEach(([ax, ay], index) => {
          const [bx, by] = outline.at(index - 1) ?? [ax, ay];
          if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
            isIn = !isIn;
        });
        return isIn;
      };

      // Dots that touch are one piece. A small piece is a star or a speck,
      // and all of it goes to one depth, set by where it is.
      const byPlace = new Map(dots.map((dot) => [`${dot.x},${dot.y}`, dot]));
      const pieces = new Map<Dot, Dot[]>();
      for (const dot of dots) {
        if (pieces.has(dot) || dot.peak <= depth.lit) continue;
        const piece = [dot];
        pieces.set(dot, piece);
        for (const member of piece) {
          for (const v of [-cell, 0, cell]) {
            for (const u of [-cell, 0, cell]) {
              const next = byPlace.get(`${member.x + u},${member.y + v}`);
              if (!next || pieces.has(next) || next.peak <= depth.lit) continue;
              pieces.set(next, piece);
              piece.push(next);
            }
          }
        }
      }
      const spread = (dot: Dot) => {
        const wave = Math.sin(dot.x * 12.9898 + dot.y * 78.233) * 43758.5453;
        return wave - Math.floor(wave) - 0.5;
      };

      const beads: Bead[] = [];
      const [sinTurn, cosTurn] = [Math.sin(depth.turn), Math.cos(depth.turn)];
      const [sinTilt, cosTilt] = [Math.sin(depth.tilt), Math.cos(depth.tilt)];
      const place = (
        dot: Dot,
        forward: number,
        bead: Pick<Bead, "r" | "rgb" | "kind">,
      ) => {
        const x = (dot.x - width / 2) * depth.scale;
        const y = (dot.y - height / 2) * depth.scale;
        const z = forward * depth.scale;
        const turnedZ = z * cosTurn - x * sinTurn;
        const tiltedZ = y * sinTilt + turnedZ * cosTilt;
        const near = distance / (distance - tiltedZ);
        beads.push({
          ...bead,
          x: width / 2 + depth.shift[0] + (x * cosTurn + z * sinTurn) * near,
          y:
            height / 2 +
            depth.shift[1] +
            (y * cosTilt - turnedZ * sinTilt) * near,
          near,
          z: tiltedZ,
        });
      };

      for (const dot of dots) {
        const isLit = dot.peak > depth.lit;
        const { ball } = depth;
        const lift = ball
          ? 1 -
            ((dot.x - ball.at[0]) ** 2 + (dot.y - ball.at[1]) ** 2) /
              ball.radius ** 2
          : 0;
        const part = depth.parts.find(
          ({ outline, from = 0 }) =>
            (!isLit || dot.peak >= from) && inside(outline, dot.x, dot.y),
        );
        if (ball ? lift <= 0 : !isLit) {
          place(dot, part && !ball ? part.forward : -depth.wall, {
            r: dot.r * 0.9,
            rgb: dot.rgb,
            kind: "wall",
          });
          continue;
        }

        let [forward, thick] = [0, depth.thick];
        const piece = pieces.get(dot);
        if (ball) {
          [forward, thick] = [Math.sqrt(lift) * ball.height, 0];
        } else if (part) {
          [forward, thick] = [part.forward, part.thick];
        } else if (depth.scatter > 0 && piece?.[0] && piece.length < 9) {
          [forward, thick] = [spread(piece[0]) * depth.scatter, 6];
        }
        const rows = Math.ceil(thick / 4);
        const white = Math.min(...dot.rgb) / 510;
        for (let row = rows; row > 0; row -= 1) {
          const lit = (1 - row / rows) ** 1.3;
          place(dot, forward - (thick * row) / rows, {
            r: dot.r * 0.98,
            rgb: [
              44 + lit * (70 + 60 * white),
              20 + lit * (34 + 60 * white),
              98 + lit * 120,
            ],
            kind: "side",
          });
        }
        place(dot, forward, {
          r: Math.min(cell / 2, dot.r * 1.12),
          rgb: dot.rgb,
          kind: "face",
        });
      }
      beads.sort((a, b) => a.z - b.z);

      const css = (rgb: Rgb, gain: number) =>
        `rgb(${rgb.map((value) => Math.min(255, Math.round(value * gain))).join(" ")})`;
      const disc = (
        context: OffscreenCanvasRenderingContext2D,
        x: number,
        y: number,
        r: number,
      ) => {
        context.beginPath();
        context.arc(x, y, r, 0, Math.PI * 2);
        context.fill();
      };

      // Drawn at twice the size, then brought down, so the beads are round.
      const large = context2d(new OffscreenCanvas(width * 2, height * 2));
      large.scale(2, 2);
      large.fillStyle = ground;
      large.fillRect(0, 0, width, height);
      const halo = context2d(new OffscreenCanvas(width, height));
      halo.filter = "blur(18px)";
      halo.globalCompositeOperation = "lighter";
      halo.fillStyle = `rgb(110 48 220 / ${depth.glow})`;
      for (const bead of beads) {
        if (bead.kind === "face") disc(halo, bead.x, bead.y, 7);
      }
      large.drawImage(halo.canvas, 0, 0);
      for (const bead of beads) {
        const { x, y, rgb } = bead;
        const r = Math.max(0.4, bead.r * bead.near * depth.scale);
        large.globalCompositeOperation =
          bead.kind === "wall" ? "lighter" : "source-over";
        if (bead.kind === "face") {
          // Lit from above, at the start side.
          const shade = large.createRadialGradient(
            x - r * 0.35,
            y - r * 0.4,
            r * 0.05,
            x,
            y,
            r,
          );
          shade.addColorStop(0, css(rgb, 1.4 * depth.gain));
          shade.addColorStop(0.5, css(rgb, 1.02 * depth.gain));
          shade.addColorStop(1, css(rgb, 0.45 * depth.gain));
          large.fillStyle = shade;
        } else {
          large.fillStyle = css(rgb, bead.kind === "wall" ? 0.9 : 1);
        }
        disc(large, x, y, r);
      }

      const small = context2d(new OffscreenCanvas(width, height));
      small.imageSmoothingQuality = "high";
      small.drawImage(large.canvas, 0, 0, width, height);
      // Fewer steps of colour, counted from the plain background so that
      // stays exact: the PNG comes out at about two thirds of the size.
      const result = small.getImageData(0, 0, width, height);
      const plain = [1, 3, 5].map((at) =>
        Number.parseInt(ground.slice(at, at + 2), 16),
      );
      for (let at = 0; at < result.data.length; at += 1) {
        const base = plain[at % 4];
        if (base === undefined) continue;
        const above = Math.round(((result.data[at] ?? 0) - base) / 6) * 6;
        result.data[at] = base + Math.max(0, above);
      }
      small.putImageData(result, 0, 0);

      const blob = await small.canvas.convertToBlob({ type: "image/png" });
      const out = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (const byte of out) text += String.fromCharCode(byte);
      return btoa(text);
    },
    {
      data: png.toString("base64"),
      cell,
      depth,
      distance: VIEW_DISTANCE,
      ground: colors.void,
    },
  );
  return Buffer.from(drawn, "base64");
}
