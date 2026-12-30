// The scene in a worker, apart from the page: it draws on through the long
// tasks in which the page loads three.js and builds the field. load-scene.ts
// starts it, hands it the cover's canvas and passes the session's calls on.

import { createLoaderScene } from "./index";
import type {
  LoaderScene,
  SceneEffort,
  SceneOptions,
  SceneProgress,
} from "./types";

export type ToWorker =
  | {
      type: "start";
      canvas: OffscreenCanvas;
      options: Omit<SceneOptions, "onFirstFrame">;
    }
  | { type: "enter" }
  | { type: "progress"; progress: SceneProgress }
  | { type: "effort"; effort: SceneEffort }
  | { type: "exit" }
  | {
      type: "resize";
      width: number;
      height: number;
      pixelRatio: number;
      phone: boolean;
    };

/**
 * here: the worker has loaded; canDraw says whether it has what the scene
 * needs. drawn: the first frame is on the screen. gone: the page is wholly
 * uncovered.
 */
export type FromWorker =
  { type: "here"; canDraw: boolean } | { type: "drawn" } | { type: "gone" };

const say = (message: FromWorker) => {
  // The dom library types a worker's own scope as a window.
  (self as unknown as Worker).postMessage(message);
};

function canDraw(): boolean {
  try {
    return (
      typeof requestAnimationFrame === "function" &&
      new OffscreenCanvas(1, 1).getContext("2d") !== null
    );
  } catch {
    return false;
  }
}

let scene: LoaderScene | null = null;

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  switch (data.type) {
    case "start":
      scene = createLoaderScene(data.canvas, {
        ...data.options,
        warm: true,
        // The frame is shown once this one ends, so the page hears of it on
        // the next: told sooner, the cover could drop its own void too early.
        onFirstFrame: () => requestAnimationFrame(() => say({ type: "drawn" })),
      });
      break;
    case "enter":
      scene?.enter();
      break;
    case "progress":
      scene?.setProgress(data.progress);
      break;
    case "effort":
      scene?.setEffort(data.effort);
      break;
    case "exit":
      void scene?.exit().then(() => say({ type: "gone" }));
      break;
    case "resize":
      scene?.resize(data.width, data.height, data.pixelRatio, data.phone);
  }
};

say({ type: "here", canDraw: canDraw() });
