// The contract between the loader's cover (the client island that owns the
// markup, the label, focus and the lift) and its scene (the 2D canvas that
// draws the black hole). The scene knows nothing of the engine or React; the
// cover tells it how far loading has come and when to leave.

/**
 * Where loading stands. Each finished step fills the disk, deepens the well
 * and sends one wave over the grid; between steps they rest, except during
 * the GPU test, the only step with a known length, so the scene never shows
 * progress it does not know. The matter falls at one steady rate throughout
 * and shows no progress.
 */
export interface SceneProgress {
  /** Steps finished, 0 to 4. A step skipped on this device counts once passed. */
  done: number;
  /**
   * The GPU test's share of its known length, 0 to 1, while it runs: the disk
   * fills and the well deepens steadily with it. Null when no test runs.
   */
  test: number | null;
  /** The field has drawn under the cover: a full disk and the deepest well. */
  ready: boolean;
}

export interface SceneOptions {
  /** CSS pixels. */
  width: number;
  height: number;
  /** The canvas backing store scale, already capped by the cover. */
  pixelRatio: number;
  /** The phone sizing: a narrow screen, as the mockup's phone frame. */
  phone: boolean;
  /**
   * Has the browser build all it needs to draw the scene before the first
   * frame, so the exit never waits for it. It takes up to half a second, so
   * only the worker asks: on the page it would hold the first paint.
   */
  warm?: boolean;
  /** Called once, after the scene's first frame has painted the void. */
  onFirstFrame?: () => void;
}

/**
 * How much the scene draws. light: a coarser grid, for the
 * GPU test's time; not used, since the full scene was measured to change
 * neither the test's verdict nor its median frame time (D-142).
 */
export type SceneEffort = "full" | "light";

export interface LoaderScene {
  /**
   * Plays the entrance over about 1 s: the stars fade in, the grid ripples
   * out from the centre, the hole's ring draws itself round. The scene paints
   * the void itself from its first frame, so the cover's own background can
   * go once onFirstFrame has run.
   */
  enter(): void;
  setProgress(progress: SceneProgress): void;
  setEffort(effort: SceneEffort): void;
  /**
   * Plays the fall through the hole and resolves when the page is wholly
   * uncovered: the hole grows past the corners of the screen with the page
   * inside it, and the grid and the disk grow with it. A second call shares
   * the first.
   */
  exit(): Promise<void>;
  /** phone as in SceneOptions, since a turned phone can cross the breakpoint. */
  resize(
    width: number,
    height: number,
    pixelRatio: number,
    phone: boolean,
  ): void;
  /** Stops the frame loop and lets go of everything. Safe to call twice. */
  dispose(): void;
}

/** Makes the scene on the cover's canvas, in a worker or on the page (load-scene.ts). */
export type CreateLoaderScene = (
  canvas: HTMLCanvasElement,
  options: SceneOptions,
) => LoaderScene;
