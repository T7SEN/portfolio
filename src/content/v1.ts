import type { ImageFile, MonoLabel, NonEmpty, Text } from "./types";

/** One view of a v1 page: the picture as it is stored, and what it shows. */
export type V1View = ImageFile & { alt: Text };

/** A page of v1 in its two views, with one caption for both. */
export type V1Shot = {
  id: "home" | "about" | "uses" | "achievements" | "contact";
  /** The page's name in v1's own bar. */
  title: Text;
  desktop: V1View;
  phone: V1View;
  caption: Text;
  /** What was taken out, and from which view. */
  leftOut: Text;
};

/** One side of the before and after. */
export type V1Side = {
  label: MonoLabel;
  title: Text;
  facts: NonEmpty<Text>;
  /** JavaScript at first load, in KB (firstLoad below). */
  kilobytes: number;
};

export type V1Copy = {
  /** The mono label over the page's title. */
  label: MonoLabel;
  compare: {
    title: Text;
    before: V1Side;
    after: V1Side;
    /** The figure's name on both sides, then how it was measured. */
    figure: { label: Text; unit: Text; note: Text };
  };
  gallery: {
    title: Text;
    /** What the pictures are, what was taken out and what is not shown. */
    notes: NonEmpty<Text>;
    views: { desktop: Text; phone: Text };
    shots: NonEmpty<V1Shot>;
  };
};

/**
 * The scripts each home page's HTML asks for at first load, gzip, in KB:
 * both production builds, measured the same way on the same day. The one
 * place either number is written.
 */
export const firstLoad = {
  v1: 631,
  now: 194,
  date: "24 December 2026",
} as const;

// v1 kept a drawing of T7SEN in the corner of every page from 1280 px, and a
// portrait on its about page at every width.
const DRAWING = "Left out: the drawing of T7SEN from the desktop view.";

/** Every shot is stored at one size per view: 1280 by 900 at 1.25, 375 by 812 at 2. */
function views(id: V1Shot["id"], alt: { desktop: Text; phone: Text }) {
  return {
    desktop: {
      src: `/v1/${id}.webp`,
      width: 1600,
      height: 1125,
      alt: alt.desktop,
    },
    phone: {
      src: `/v1/${id}-phone.webp`,
      width: 750,
      height: 1624,
      alt: alt.phone,
    },
  } as const;
}

// The archive of v1 (REQ-CNT-09): a short before and after, then five of its
// pages as pictures. Facts only: what v1 held is read from its code, and
// nothing here says why it was replaced. What was taken out of a picture is
// said under it, since v1 drew a likeness of T7SEN and this site is faceless
// (REQ-SEO-05), and since one line made a claim with no evidence (A15).
export const v1 = {
  label: ["Archive", "First version"],
  compare: {
    title: "Before and after",
    before: {
      label: ["Before"],
      title: "t7sen.com v1",
      facts: [
        "First commit on 29 November 2025.",
        "Styled as a cyberpunk console.",
        "Visitors earned experience points and achievements.",
        "It had a guestbook and a live dashboard.",
      ],
      kilobytes: firstLoad.v1,
    },
    after: {
      label: ["After"],
      title: "This site",
      facts: [
        "The text of every page is in the HTML.",
        "The 3D is an extra on top of it.",
        "Every project is one click away.",
      ],
      kilobytes: firstLoad.now,
    },
    figure: {
      label: "JavaScript the home page loads first",
      unit: "KB",
      note: `The scripts the home page's HTML asks for at first load, gzip. Both are production builds, measured the same way on ${firstLoad.date}. On this site the 3D loads after that.`,
    },
  },
  gallery: {
    title: "Five pages of v1",
    notes: [
      "Each page at 1280 px wide and at 375 px wide, taken on 24 December 2026 from a copy of v1 run on a PC.",
      "The drawing of T7SEN and one claim are left out of the pictures.",
      "The dashboard and the guestbook are not shown, since the services behind them are gone.",
    ],
    views: { desktop: "Desktop", phone: "Phone" },
    shots: [
      {
        id: "home",
        title: "Home",
        ...views("home", {
          desktop:
            "The v1 home page on a desktop: the headline Secure Code. Elite Performance. over a network of thin lines, a short introduction and a Buy me a coffee button.",
          phone:
            "The v1 home page on a phone: the same headline, introduction and button in one column, with a menu button at the top.",
        }),
        caption:
          "The headline, an introduction typed letter by letter, and a Buy me a coffee button.",
        leftOut:
          "Left out: the drawing of T7SEN from the desktop view, and one claim from both.",
      },
      {
        id: "about",
        title: "About",
        ...views("about", {
          desktop:
            "The v1 about page on a desktop: the name t7sen and a paragraph beside a grid of eight tools, Next.js to Three.js, over a dotted globe, with a short log below the grid.",
          phone:
            "The v1 about page on a phone: the name t7sen and its paragraph over the dotted globe, then the first tools of the grid.",
        }),
        caption: "A paragraph, the tools and a short log over a turning globe.",
        leftOut:
          "Left out: the drawing of T7SEN and one claim, from both views.",
      },
      {
        id: "uses",
        title: "Uses",
        ...views("uses", {
          desktop:
            "The v1 uses page on a desktop: the title Gear beside twelve cards in four groups, Workstation, Peripherals, Development and Stack, each card with a coloured rarity dot.",
          phone:
            "The v1 uses page on a phone: the gear cards in one column, running under the page's header and its footer.",
        }),
        caption:
          "Hardware and software, each with a rarity from common to legendary.",
        leftOut: DRAWING,
      },
      {
        id: "achievements",
        title: "Achievements",
        ...views("achievements", {
          desktop:
            "The v1 achievements page on a desktop: the rank GUEST_USER with 10 of 3611 experience points, over twelve achievement cards, one earned and six still secret.",
          phone:
            "The v1 achievements page on a phone: the rank and its progress bar, then the first achievement cards in one column.",
        }),
        caption:
          "A new visitor's rank, 10 of 3,611 experience points, and the cards still to earn.",
        leftOut: DRAWING,
      },
      {
        id: "contact",
        title: "Contact",
        ...views("contact", {
          desktop:
            "The v1 contact page on a desktop: the title Initialize Contact over a form at step 1 of 3, with one field for a name and a Continue button.",
          phone:
            "The v1 contact page on a phone: the same title, name field and Continue button in one column.",
        }),
        caption: "The contact form, one question at a time in three steps.",
        leftOut: DRAWING,
      },
    ],
  },
} as const satisfies V1Copy;
