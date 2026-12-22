"use client";

import { useEffect } from "react";

import { calmStore } from "@/lib/calm-store";

/**
 * Puts calm on the html element as data-calm while the page runs, so CSS can
 * read it: the calm variant drops every hover lift and nudge, and page moves
 * become fades (REQ-A11Y-03, REQ-A11Y-04). It renders nothing, and the static
 * HTML has no data-calm; CSS reads OS reduced motion by itself until then.
 */
export function CalmMirror() {
  useEffect(() => calmStore.mirror(document.documentElement), []);
  return null;
}
