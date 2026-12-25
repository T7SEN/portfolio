import type { Metadata } from "next";

import { EngineView } from "./engine-view";

export const metadata: Metadata = {
  title: "Engine",
  robots: { index: false, follow: false },
};

export default function EnginePage() {
  return (
    <div className="p-6">
      <h1 className="font-mono text-sm tracking-widest">Engine</h1>
      <p className="mt-4 text-muted">
        Development only. The engine alone: force a tier with ?tier=1, 2 or 3,
        set the particles with ?count=, start calm with ?calm=1, show a chapter
        with ?chapter= and ?progress= (0 to 1), send the stages of a wide
        desktop, the dot low and the study shapes at the side, with
        ?stage=split, set the contact sky&apos;s moment with ?when= (an ISO
        time), trace it as typed words do with ?words= (how many) or show one
        constellation by its short name with ?reveal=, draw the soft fallback
        field with ?look=soft, draw the making-of passes in a row of five flat
        cards, the T7 mark in the middle one, with ?passes=1, or one card in the
        middle with the mark inside it in one pass with ?pass= (points,
        velocity, density, glow or final), play an easter egg once it is ready
        with ?egg= (gg, mark or flip), send one ripple across the field once it
        is ready with ?ripple=1, play one carry of a page change once it is
        ready with ?carry= (scatter, reform into a sample title and picture, or
        gather), send the sound&apos;s levels to the about strands with ?audio=
        (three numbers from 0 to 1, or wave for moving ones), and show only the
        field with ?bare=1.
      </p>
      <EngineView />
    </div>
  );
}
