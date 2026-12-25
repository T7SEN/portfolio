import type { Text } from "./types";

export type Offer = { title: Text; description: Text };

export type Services = {
  offers: readonly [Offer, Offer];
  also: Text;
  /** The line for recruiters, under the offers in the contact chapter. */
  hiring: Text;
};

// The two headline offers carry the pitch; everything else fits on one line
// (REQ-CNT-11). The hiring line names no form.
export const services = {
  offers: [
    {
      title: "3D and WebGPU hero scenes",
      description:
        "An interactive 3D scene for your brand or product, with a fallback for every device.",
    },
    {
      title: "Interactive campaigns and web games",
      description:
        "People can play and share them, and I build them to load fast.",
    },
  ],
  also: "Also: full sites with motion, creator tools, desktop apps and Discord bots.",
  // The lead role (D-178).
  hiring: "Hiring a software architect? Send a message the same way.",
} satisfies Services;
