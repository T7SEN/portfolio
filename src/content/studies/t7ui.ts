import type { ShortStudy } from "../types";

const repo = "https://github.com/T7SEN/fm-t7ui" as const;

// What, stack and links follow the project's public README and build files
// as read on 25 Dec 2026, where HarmonyX is the 0Harmony reference and Unity
// UI Toolkit the UIElements module. The lines and the why are T7SEN's own
// statements, agreed the same day (D-247). It is released as a beta, so the
// words say beta and give no version, which would go stale; the launch list
// checks them against the README (REQ-CNT-04).
export const t7ui = {
  kind: "short",
  slug: "t7ui",
  title: "T7UI",
  tag: "Game mod",
  listing: {
    kind: "Short-form",
    studyLabel: "Short study",
    line: "A Football Manager 27 plugin that shows numbers instead of words.",
    stack: ["C#", "BepInEx 6", "HarmonyX"],
    what: "An unofficial Football Manager 27 plugin in beta: condition, sharpness and jadedness as coloured numbers.",
    builtWith: "C#, BepInEx 6, HarmonyX",
    secondary: { label: "Repo", href: repo },
  },
  what: "A Windows plugin for Football Manager 27, in beta: condition, sharpness and jadedness as coloured numbers, technical and set piece attributes in one list, and the next reserve and youth fixtures in the top bar.",
  why: "To read a squad's condition at a glance, in a mod built for game updates: a feature that keeps failing switches itself off and the game carries on.",
  stack: [
    "C#",
    "BepInEx 6",
    "HarmonyX",
    "Il2CppInterop",
    "Unity UI Toolkit",
    "xUnit v3",
  ],
  links: [
    { label: "github.com/T7SEN/fm-t7ui", href: repo },
    { label: "Releases", href: `${repo}/releases` },
  ],
  inProgress: false,
} satisfies ShortStudy;
