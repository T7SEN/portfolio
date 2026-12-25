import { site } from "./site";
import { t7senUrlSite } from "./studies/t7sen-url";
import type { Link, NonEmpty, Text } from "./types";

/** One group of skills under its mono label. */
export type SkillGroup = { label: Text; items: NonEmpty<Text> };

export type About = {
  heading: Text;
  /** The real-time thread (REQ-CNT-08). */
  paragraphs: readonly [Text, Text];
  /** T7SEN's own links: the home chapter's outline pills. */
  links: NonEmpty<Link>;
  /**
   * The /about page's Elsewhere list: the links above, then t7sen-url's live
   * site, which its study has on record.
   */
  elsewhere: NonEmpty<Link>;
  cv: {
    text: Text;
    link: Link & { href: "/contact" };
    /** The short form: the home chapter's pill and the /about action. */
    ask: Link & { href: "/contact" };
  };
  skills: NonEmpty<SkillGroup>;
};

const links = [site.github] as const satisfies About["links"];

// The CV is sent on request and never published: no file, no download link
// (REQ-CNT-08).
export const about = {
  heading: "Real time, end to end.",
  paragraphs: [
    // The lead role and its interests (D-178).
    "I'm T7SEN, a software architect. I like software that runs in real time: every frame has to land, and people leave the moment it stalls.",
    "I build for the web the same way, and my interests are security, WebGPU and three.js.",
  ],
  links,
  elsewhere: [...links, t7senUrlSite],
  cv: {
    text: "I only send my CV on request.",
    link: { label: "Send a message to ask for it", href: "/contact" },
    ask: { label: "Ask for my CV", href: "/contact" },
  },
  skills: [
    { label: "Graphics", items: ["WebGPU", "TSL", "three.js"] },
    { label: "Motion", items: ["GSAP", "Lenis"] },
    { label: "Product", items: ["Next.js", "React", "TypeScript"] },
    {
      label: "Real-time backends",
      items: ["Cloudflare Workers", "Durable Objects"],
    },
    { label: "Desktop", items: ["Rust", "Tauri 2", "C#"] },
  ],
} satisfies About;
