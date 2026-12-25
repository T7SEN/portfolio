import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { cellFor } from "../../src/engine/runtime/halftone-rules";
import { BLOOM_MARK_AT, calmProgress } from "../../src/engine/runtime/story";
import {
  SKY_CONSTELLATIONS,
  SKY_SEGMENTS,
  SKY_STARS,
} from "../../src/engine/sky/catalogue";
import {
  constellationsInView,
  createPlaced,
  placeSky,
  prepareSky,
  skyFrame,
} from "../../src/engine/sky/sky";
import type { SkyView } from "../../src/engine/types";
import { WORK_SHAPES } from "../../src/engine/story";
import { quietServices } from "../support/quiet";
import { drawInDepth, type Depth } from "./frame-depth";
import { readSurface, watchErrors } from "./frame-times";
import { pixelStats, type Box } from "./pixels";

// The share cards' pictures (REQ-SEO-02): one real tier 1 frame of the field
// for each page, 690 by 630, which the card sets at its end side with its
// first 200 px faded into the plain background. They are written into
// assets/og, so they run only when asked, headed on a real GPU:
//   CAPTURE_SHARE=1 pnpm exec playwright test --config playwright.engine.config.ts share-frames
// SHARE_DIR writes them elsewhere instead, to look at a capture before it
// replaces the files the cards read.
//
// The checks read the frame as the browser took it. Then its dots are drawn
// again in space, so every card has depth (frame-depth.ts) [T7SEN,
// 24 Dec 2026], and that picture is what the card reads, as a PNG.

const VIEW = '[data-testid="engine-view"]';
const HOST = `${VIEW} [data-part="host"]`;
const CANVAS = `${HOST} > canvas`;
const OUT_DIR = process.env.SHARE_DIR ?? "assets/og";

const PICTURE = { width: 690, height: 630 } as const;
// The pictures in depth came out at 155 to 326 KB on 24 Dec 2026.
const TARGET_BYTES = 380 * 1024;

// Any channel above this is a shape's own dot, not the dim grid behind the
// study shapes or the dot's halo.
const BRIGHT = 130;
// The wordmark's picture has a limit of its own, since the lines round it run
// out of the frame: they reach 175 at the edges, the letters 250 (24 Dec 2026).
const BRIGHT_LETTERS = 200;
// A shape keeps its bright dots off the first 120 px, where the fade is
// strongest, and this far off the other three edges.
const CLEAR_START = 120;
const CLEAR_EDGE = 12;
// About ten pixels of the band round the picture; one bead covers about fifty.
const EDGE_SPECK = 0.0001;
// The start edge stays close to the card's plain background: the mean
// relative luminance of the first 60 px. Read on 24 Dec 2026: 0.0022 to
// 0.0054 over the eleven pictures; the void token itself is 0.0022.
const START_WIDTH = 60;
const START_LUMINANCE = 0.012;

// A live frame waits until the field has flowed to where it is held, and the
// adaptive resolution has come back up after the start.
const LIVE_MS = 6_000;
const CALM_MS = 1_000;

// A moment at which Orion stands whole over AlUla, clear of the frame's
// edges; its lines are the ones the words trace.
const SKY_AT = "2026-12-24T23:00:00Z";
const SKY_FIGURE = "Ori";

interface Frame {
  file: string;
  what: string;
  /** The development page's window. Shapes and lines are sized from it. */
  view: { width: number; height: number };
  /** Where the picture's top start corner sits in that window. */
  at: { x: number; y: number };
  query: string;
  /** Calm draws one settled still. The states calm never shows are live. */
  calm: boolean;
  /**
   * The least share of the picture's pixels that are lit: about half what
   * the capture of 24 Dec 2026 read.
   */
  lit: number;
  /**
   * For a picture of one shape, whole: no channel at the edges is above
   * this. Null for the pictures that run through the frame.
   */
  edgeLimit: number | null;
  /** How the frame's dots stand in space. */
  depth: Depth;
}

const SOLID = {
  turn: -0.52,
  tilt: 0.2,
  scale: 0.94,
  shift: [25, 0],
  thick: 70,
  lit: 0.42,
  wall: 120,
  glow: 0.16,
  gain: 1,
  parts: [],
  ball: null,
  scatter: 0,
} as const satisfies Depth;

/** The flow lines: ribbons, with the specks round them at many depths. */
const RIBBONS: Depth = {
  ...SOLID,
  thick: 44,
  lit: 0.3,
  wall: 94,
  scatter: 320,
};

/** One of ArcheLab's three lines of text, raised off the message. */
const textLine = (y: number, end: number): Depth["parts"][number] => ({
  outline: [
    [170, y - 14],
    [end, y - 14],
    [end, y + 14],
    [170, y + 14],
  ],
  forward: 46,
  thick: 46,
  from: 0.55,
});

// Where the parts of a shape are, read off the captured frames. The panes and
// the playing cards each stand at their own depth, the front one first.
const STUDY_DEPTHS: Record<(typeof WORK_SHAPES)[number], Depth> = {
  "making-of": {
    ...SOLID,
    turn: 0.33,
    tilt: 0.18,
    scale: 0.88,
    shift: [10, -5],
    thick: 14,
    wall: 120,
    parts: [
      {
        outline: [
          [294, 120],
          [664, 96],
          [666, 376],
          [284, 376],
        ],
        forward: 60,
        thick: 14,
      },
      {
        outline: [
          [246, 172],
          [592, 156],
          [588, 428],
          [230, 422],
        ],
        forward: 15,
        thick: 14,
      },
      {
        outline: [
          [190, 224],
          [592, 200],
          [516, 482],
          [178, 470],
        ],
        forward: -30,
        thick: 14,
      },
      {
        outline: [
          [134, 270],
          [592, 250],
          [452, 526],
          [122, 508],
        ],
        forward: -75,
        thick: 14,
      },
    ],
  },
  "coup-online": {
    ...SOLID,
    turn: -0.44,
    scale: 0.98,
    shift: [15, 0],
    thick: 16,
    wall: 90,
    parts: [
      {
        outline: [
          [292, 150],
          [492, 150],
          [492, 430],
          [292, 430],
        ],
        forward: 50,
        thick: 16,
      },
      {
        outline: [
          [204, 190],
          [292, 160],
          [492, 160],
          [584, 190],
          [530, 448],
          [258, 448],
        ],
        forward: 0,
        thick: 16,
      },
      {
        outline: [
          [120, 240],
          [210, 180],
          [584, 180],
          [664, 240],
          [560, 482],
          [236, 482],
        ],
        forward: -48,
        thick: 16,
      },
    ],
  },
  archelab: {
    ...SOLID,
    shift: [10, 0],
    thick: 26,
    wall: 76,
    parts: [textLine(238, 552), textLine(280, 456), textLine(322, 376)],
  },
};

/** The work chapter's step for a study, whole, in the end half of a wide window. */
function study(file: string, slug: (typeof WORK_SHAPES)[number]): Frame {
  const progress = (WORK_SHAPES.indexOf(slug) + 0.5) / WORK_SHAPES.length;
  return {
    file,
    what: `the ${slug} shape`,
    view: { width: 1444, height: 800 },
    at: { x: 654, y: 85 },
    query: `stage=split&chapter=work&progress=${progress}`,
    calm: true,
    lit: 0.07,
    edgeLimit: BRIGHT,
    depth: STUDY_DEPTHS[slug],
  };
}

// The windows are chosen so each shape comes out a little to the end of the
// picture's middle, since the text ends 62 px into it. The field chapter's
// shapes and the dot sit in the middle of the window, so theirs is a little
// wider than the picture and the picture is taken from its start side.
const FRAMES: readonly Frame[] = [
  {
    file: "home.png",
    what: "the T7 mark",
    view: { width: 820, height: 630 },
    at: { x: 10, y: 0 },
    query: `chapter=bloom&progress=${BLOOM_MARK_AT}`,
    calm: false,
    lit: 0.08,
    edgeLimit: BRIGHT,
    depth: { ...SOLID, tilt: 0.22, thick: 85, wall: 135 },
  },
  {
    // The flow drawing in, just before the mark can be read in it.
    file: "work.png",
    what: "the field in bloom, before it settles into a shape",
    view: { width: 820, height: 630 },
    at: { x: 10, y: 0 },
    query: "chapter=bloom&progress=0.36",
    calm: false,
    lit: 0.055,
    edgeLimit: null,
    // The bloom raised into a dome.
    depth: {
      ...SOLID,
      turn: -0.3,
      tilt: 0.45,
      shift: [20, 0],
      wall: 40,
      glow: 0.05,
      ball: { at: [355, 300], radius: 300, height: 210 },
    },
  },
  study("making-of.png", "making-of"),
  study("coup-online.png", "coup-online"),
  study("archelab.png", "archelab"),
  {
    // A short study has no shape of its own, so its card shows the flow
    // lines. Two have their own part of them: here where the closed line
    // opens from the start side.
    file: "t7sen-url.png",
    what: "the flow lines, the closed line's start side",
    view: { width: 1600, height: 1200 },
    at: { x: 0, y: 285 },
    query: "chapter=making-of&progress=0.5",
    calm: true,
    lit: 0.012,
    edgeLimit: null,
    depth: RIBBONS,
  },
  {
    // And here where it comes round at the end side, in a taller window.
    file: "t7ui.png",
    what: "the flow lines, the closed line's end side",
    view: { width: 1200, height: 1500 },
    at: { x: 510, y: 435 },
    query: "chapter=making-of&progress=0.5",
    calm: true,
    lit: 0.012,
    edgeLimit: null,
    depth: RIBBONS,
  },
  {
    // Live, with sound levels sent, so the strands stand as high as they do
    // while the site's sound plays; without it they are nearly flat here.
    file: "about.png",
    what: "the three strands",
    view: { width: 1000, height: 1600 },
    at: { x: 155, y: 189 },
    query: "chapter=about&progress=0.5&audio=0.7,1,0.7",
    calm: false,
    lit: 0.01,
    edgeLimit: null,
    depth: { ...SOLID, thick: 80, wall: 130 },
  },
  {
    file: "contact.png",
    what: "the sky over AlUla with Orion traced",
    view: { width: 2400, height: 1500 },
    at: { x: 1530, y: 0 },
    query: `chapter=contact&progress=1&when=${SKY_AT}&words=40`,
    calm: true,
    lit: 0.09,
    edgeLimit: null,
    // The traced lines are solid; each star stands at its own depth.
    depth: { ...SOLID, thick: 40, lit: 0.62, wall: 90, scatter: 340 },
  },
  {
    // The dot at the end of its glide, where it is at its largest.
    file: "privacy.png",
    what: "the hero's dot",
    view: { width: 820, height: 630 },
    at: { x: 10, y: 0 },
    query: "chapter=hero&progress=1",
    calm: false,
    lit: 0.03,
    edgeLimit: BRIGHT,
    // The dot and the soft rings round it, raised into a ball.
    depth: {
      ...SOLID,
      scale: 1.45,
      shift: [15, 0],
      wall: 50,
      glow: 0.1,
      gain: 2.2,
      ball: { at: [345, 315], radius: 82, height: 82 },
    },
  },
  {
    file: "v1.png",
    what: "the T7SEN wordmark",
    view: { width: 760, height: 630 },
    at: { x: 4, y: 0 },
    query: `chapter=bloom&progress=${calmProgress("bloom", 0)}`,
    calm: true,
    lit: 0.04,
    edgeLimit: BRIGHT_LETTERS,
    // The letters are thick; the lines round them stay thin.
    depth: {
      ...SOLID,
      turn: -0.42,
      scale: 1,
      shift: [15, 0],
      thick: 10,
      wall: 110,
      parts: [
        {
          outline: [
            [112, 256],
            [636, 256],
            [636, 374],
            [112, 374],
          ],
          forward: 0,
          thick: 64,
        },
      ],
    },
  },
];

/** The width and height a PNG says it has. */
function pngSize(png: Buffer) {
  expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** The box round the traced constellation's stars, in the window's pixels. */
function figureBox(view: { width: number; height: number }): Box {
  const at = Date.parse(SKY_AT);
  const sky = prepareSky(
    {
      stars: SKY_STARS,
      segments: SKY_SEGMENTS,
      constellations: SKY_CONSTELLATIONS,
    },
    at,
  );
  const placed = placeSky(
    sky,
    at,
    skyFrame(view.width, view.height),
    { turn: 0, tilt: 0 },
    createPlaced(sky.count),
  );
  const figure = constellationsInView(sky, placed).find(
    ({ index }) => SKY_CONSTELLATIONS[index] === SKY_FIGURE,
  );
  const stars = (figure?.segments ?? []).flatMap((segment) => [
    sky.segments[segment * 4] ?? 0,
    sky.segments[segment * 4 + 1] ?? 0,
  ]);
  const xs = stars.map((star) => placed.x[star] ?? 0);
  const ys = stars.map((star) => placed.y[star] ?? 0);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

test.beforeEach(async ({ context }) => {
  await quietServices(context);
});

for (const frame of FRAMES) {
  const { file, what, view: size, at } = frame;
  test(`REQ-SEO-02 the share card picture ${file} is a tier 1 frame of ${what}`, async ({
    page,
    browser,
    browserName,
  }) => {
    test.skip(
      process.env.CAPTURE_SHARE !== "1",
      "Set CAPTURE_SHARE=1 to write the share card pictures into assets/og",
    );

    const { errors } = watchErrors(page);
    await page.setViewportSize(size);
    await page.goto(
      `/engine?tier=1&bare=1${frame.calm ? "&calm=1" : ""}&${frame.query}`,
    );
    // The development server's badge, and the real cursor: the capture
    // never stirs the field.
    await page.addStyleTag({
      content: `nextjs-portal { display: none; } ${HOST} { pointer-events: none !important; }`,
    });

    const view = page.locator(VIEW);
    await expect(view).toHaveAttribute("data-ready", "true", {
      timeout: 90_000,
    });
    await expect(view).toHaveAttribute("data-tier", "1");
    await expect(view).toHaveAttribute("data-live-look", "halftone");
    await page.waitForTimeout(frame.calm ? CALM_MS : LIVE_MS);

    expect(await page.locator(HOST).boundingBox()).toEqual({
      x: 0,
      y: 0,
      ...size,
    });
    const png = await page.screenshot({ clip: { ...at, ...PICTURE } });
    // Every canvas pixel is one of the picture's: the adaptive resolution
    // had not stepped down when it was taken.
    const surface = await readSurface(page, CANVAS);
    expect(surface).toMatchObject({
      backend: "webgpu",
      isSoftware: false,
      ...size,
    });
    expect(pngSize(png)).toEqual(PICTURE);

    const all = await pixelStats(page, png);
    const start = await pixelStats(page, png, [
      { x: 0, y: 0, width: START_WIDTH, height: PICTURE.height },
    ]);
    const rim = [
      { x: 0, y: 0, width: CLEAR_START, height: PICTURE.height },
      {
        x: PICTURE.width - CLEAR_EDGE,
        y: 0,
        width: CLEAR_EDGE,
        height: PICTURE.height,
      },
      { x: 0, y: 0, width: PICTURE.width, height: CLEAR_EDGE },
      {
        x: 0,
        y: PICTURE.height - CLEAR_EDGE,
        width: PICTURE.width,
        height: CLEAR_EDGE,
      },
    ];
    const edges = await pixelStats(page, png, rim, frame.edgeLimit ?? BRIGHT);

    const drawn = await drawInDepth(
      page,
      png,
      cellFor(size.width),
      frame.depth,
    );
    const solid = await pixelStats(page, drawn);
    const solidEdges = await pixelStats(
      page,
      drawn,
      rim,
      frame.edgeLimit ?? BRIGHT,
    );
    const solidStart = await pixelStats(page, drawn, [
      { x: 0, y: 0, width: START_WIDTH, height: PICTURE.height },
    ]);

    console.log(
      `share ${join(OUT_DIR, file)} ${PICTURE.width} x ${PICTURE.height} from ${size.width} x ${size.height} at ${at.x}, ${at.y}, ` +
        `${drawn.length} bytes in depth, ${png.length} flat, lit share ${solid.litShare.toFixed(4)} and ${all.litShare.toFixed(4)}, brightest ${all.brightest}, ` +
        `start edge ${solidStart.meanLuminance.toFixed(4)} and ${start.meanLuminance.toFixed(4)}, bright at the edges ${solidEdges.litShare.toFixed(5)} and ${edges.litShare.toFixed(5)}, ` +
        `gpu ${surface.gpu} browser ${browserName} ${browser.version()}`,
    );

    expect(all.litShare, "the field is drawn").toBeGreaterThan(frame.lit);
    expect(
      start.meanLuminance,
      "the start edge is close to the plain background",
    ).toBeLessThan(START_LUMINANCE);
    if (frame.edgeLimit !== null) {
      expect(edges.litShare, "the shape is whole, clear of the edges").toBe(0);
      // A pixel or two of a thin line may reach the edge once drawn in depth;
      // a shape cut off there would light far more.
      expect(solidEdges.litShare, "and still is, drawn in depth").toBeLessThan(
        EDGE_SPECK,
      );
    }
    if (file === "contact.png") {
      const sent = JSON.parse(
        (await view.getAttribute("data-sky")) ?? "null",
      ) as SkyView | null;
      expect(SKY_CONSTELLATIONS[sent?.trace?.constellation ?? -1]).toBe(
        SKY_FIGURE,
      );
      const box = figureBox(size);
      expect(box.x - at.x).toBeGreaterThan(CLEAR_START);
      expect(box.y - at.y).toBeGreaterThan(CLEAR_EDGE);
      expect(box.x + box.width - at.x).toBeLessThan(PICTURE.width - CLEAR_EDGE);
      expect(box.y + box.height - at.y).toBeLessThan(
        PICTURE.height - CLEAR_EDGE,
      );
    }
    expect(pngSize(drawn)).toEqual(PICTURE);
    expect(solid.litShare, "the frame is drawn in depth").toBeGreaterThan(
      frame.lit / 2,
    );
    expect(
      solidStart.meanLuminance,
      "the start edge stays close to the plain background",
    ).toBeLessThan(START_LUMINANCE);
    expect(drawn.length).toBeLessThanOrEqual(TARGET_BYTES);
    expect(errors).toEqual([]);

    // Written only once every check has passed, so a failed capture never
    // replaces a picture a card reads.
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, file), drawn);
  });
}
