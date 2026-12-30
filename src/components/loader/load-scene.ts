import type { CreateLoaderScene } from "./scene/types";
import type { FromWorker, ToWorker } from "./scene/worker";

/** The scene drawn by the page itself, where no worker can draw it. */
async function onThePage(): Promise<CreateLoaderScene> {
  const { createLoaderScene } = await import("./scene");
  return createLoaderScene;
}

/** The scene's worker once it has answered, or null where it cannot draw. */
function startWorker(signal: AbortSignal): Promise<Worker | null> {
  if (
    typeof Worker !== "function" ||
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen !== "function"
  ) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      // Written out whole, so the build makes the worker a file of its own.
      worker = new Worker(new URL("./scene/worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      // A policy or a setting that allows no worker.
      resolve(null);
      return;
    }
    signal.addEventListener("abort", () => worker.terminate(), { once: true });
    const settle = (canDraw: boolean) => {
      worker.onmessage = null;
      worker.onerror = null;
      if (!canDraw) worker.terminate();
      resolve(canDraw ? worker : null);
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) =>
      settle(data.type === "here" && data.canDraw);
    // One of its files did not load, or it broke as it started.
    worker.onerror = () => settle(false);
  });
}

/** The scene's calls, passed on to the worker that draws it. */
function inWorker(worker: Worker): CreateLoaderScene {
  return (canvas, { onFirstFrame, ...options }) => {
    const send = (message: ToWorker, handOver: Transferable[] = []) =>
      worker.postMessage(message, handOver);
    let isOver = false;
    let leaving: Promise<void> | null = null;
    let left = (): void => undefined;
    // A scene that broke, or was let go, can uncover nothing more.
    const end = () => {
      isOver = true;
      left();
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === "drawn") onFirstFrame?.();
      else if (data.type === "gone") end();
    };
    worker.onerror = end;
    const offscreen = canvas.transferControlToOffscreen();
    send({ type: "start", canvas: offscreen, options }, [offscreen]);
    return {
      enter: () => send({ type: "enter" }),
      setProgress: (progress) => send({ type: "progress", progress }),
      setEffort: (effort) => send({ type: "effort", effort }),
      exit() {
        if (isOver) return Promise.resolve();
        leaving ??= new Promise<void>((resolve) => {
          left = resolve;
          send({ type: "exit" });
        });
        return leaving;
      },
      resize: (width, height, pixelRatio, phone) =>
        send({ type: "resize", width, height, pixelRatio, phone }),
      dispose() {
        worker.terminate();
        end();
      },
    };
  };
}

/**
 * The scene's maker: drawn in a worker, so the picture moves on through the
 * long tasks in which the page loads three.js and builds the field, or by the
 * page itself where a browser has no worker that can draw. signal lets go of a
 * worker the cover no longer needs.
 */
export async function loadLoaderScene(
  signal: AbortSignal,
): Promise<CreateLoaderScene> {
  const worker = await startWorker(signal);
  return worker === null ? onThePage() : inWorker(worker);
}
