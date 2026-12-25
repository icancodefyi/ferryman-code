/**
 * The mascot contract (STYLE.md "Mascot"): <Mascot {...MascotProps} />.
 *
 * Two cuts:
 * - bust: 16x16, the app's own mark (RelayMark).
 * - body: 24x24, one of the ferry crew, whole. The message box, empty and first-run states and the working indicator.
 *
 * Frames sit side by side in one strip (pixel.css `.px-strip`), frame 0 is the still every pose shows under reduced
 * motion. The crew is drawn by packages/ui/scripts/crew.py.
 */

export type MascotPose =
  | "idle" // breathing, an occasional blink and look round
  | "working" // busy: punting, cracking a shell, fishing, paddling, catching a fly, rowing
  | "thinking" // eyes up
  | "done" // both arms up, then holds
  | "sleeping" // eyes shut, a "z" rises
  | "error" // dazed, a "!" beside it
  | "wave" // first run, hello
  | "look"; // eyes on the pointer: a still per direction, picked with --px-frame (GazeMascot)

export type MascotCut = "bust" | "body";

/** The ferry crew, drawn in packages/ui/scripts/crew.py. */
export type MascotCharacter = "ferryman" | "otter" | "heron" | "turtle" | "frog" | "boat";

/** A skin ramp (pixel.css `.px-skin-*`); "medium-light" is the one in :root. */
export type SkinTone = "light" | "medium-light" | "medium" | "medium-dark" | "dark";

export const MASCOT_GRID: Record<MascotCut, { w: number; h: number }> = {
  bust: { w: 16, h: 16 },
  body: { w: 24, h: 24 },
};

/**
 * Frame budget per pose. fps stays in 4..8: pixel things move in held frames.
 * `loop: false` plays once and holds the last frame. `still`: the frames are
 * never played; the caller picks one with `--px-frame` (the idle blink stays).
 */
export const MASCOT_POSES: Record<MascotPose, { frames: number; fps: number; loop: boolean; still?: boolean }> = {
  // Two seconds: room for a breath and one fidget. A two-frame breath is held to fill it.
  idle: { frames: 8, fps: 4, loop: true },
  working: { frames: 4, fps: 8, loop: true },
  thinking: { frames: 2, fps: 3, loop: true },
  done: { frames: 3, fps: 8, loop: false },
  sleeping: { frames: 2, fps: 2, loop: true },
  error: { frames: 2, fps: 4, loop: true },
  wave: { frames: 4, fps: 8, loop: false },
  // Centre, then N, NE, E, SE, S, SW, W, NW. Drawn by crew.py.
  look: { frames: 9, fps: 8, loop: false, still: true },
};

export type MascotProps = {
  pose?: MascotPose; // default "idle"
  cut?: MascotCut; // default "body"
  /** Integer scale only: bust 1x = 16px, body 1x = 24px. */
  scale?: 1 | 2 | 3 | 4 | 6 | 8;
  /** false shows frame 0 (default true). Reduced motion always shows frame 0. */
  animate?: boolean;
  /** Accessible name; omitted = decorative (aria-hidden). */
  label?: string;
  className?: string;
  /** Body only. Omitted = the companion picked in Settings. */
  character?: MascotCharacter;
  /** Body only. Omitted = the skin tone picked in Settings. */
  tone?: SkinTone;
};
