"use client";

import { useLayoutEffect } from "react";

import { startSectionAddress } from "./section-address-session";

/**
 * Keeps the home page's address on the chapter being read, "/#work" and so
 * on, and takes Back to the place the page was left at (REQ-NAV-06, D-170;
 * section-address-session.ts). Before the first paint, so the page is never
 * seen anywhere else on the way. Renders nothing, so the static HTML is the
 * same without it.
 */
export function SectionAddress() {
  useLayoutEffect(() => startSectionAddress(), []);
  return null;
}
