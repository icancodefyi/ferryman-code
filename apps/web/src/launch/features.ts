// What this build shows the person (docs/launch-features.md). A hidden part keeps its code: it comes back by changing its
// flag here. Nothing is deleted, so the clean-up can come after launch.

export const SHOWN = {
  /** Ferryman's own engine (`ferryman`), its credits and keys. */
  ferrymanEngine: false,
  /** Ferryman Cloud: plans, offers, gifts, and the cloud start page. */
  cloud: false,
  /** Automations: scheduled runs. Its runner runs on the Ferryman engine, so it waits for the update that brings it back. */
  automations: false,
} as const;

/** Whether an engine is listed to the person. */
export const engineShown = (id: string): boolean => id !== "ferryman" || SHOWN.ferrymanEngine;
