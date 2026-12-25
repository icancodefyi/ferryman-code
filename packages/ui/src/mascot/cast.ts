/**
 * The crew: who plays the mascot's body, and in which skin tone. Settings > Appearance > Companion picks one for this
 * device (localStorage); every body `<Mascot>` without an explicit `character` follows it.
 *
 * Each companion's body is its own generated chunk (`./crew/<id>.ts`, from packages/ui/scripts/crew.py), so the app only
 * loads the one in use. The stored pick starts loading when this module is first imported; until it lands a body mascot
 * holds its space empty, and a chunk that fails to load leaves it empty until the pick is made again.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { MascotCharacter, MascotPose, SkinTone } from "./poses";

/** One SVG path per colour token (pixel.css `--id-*`), the frames side by side. */
export type MascotPath = readonly [token: string, d: string];
/** `blink`: painted over the frames while the eyes are shut. */
export type MascotSheet = { readonly paths: ReadonlyArray<MascotPath>; readonly blink?: ReadonlyArray<MascotPath> };
export type MascotBody = Record<MascotPose, MascotSheet>;

/** `skin`: a skin tone shows on it. */
export type CastMember = { id: MascotCharacter; name: string; line: string; skin: boolean };

export const CAST: ReadonlyArray<CastMember> = [
  { id: "ferryman", name: "Ferryman", line: "Lantern up. Carries your work across.", skin: true },
  { id: "otter", name: "Otter", line: "Cracks hard problems on its tummy.", skin: false },
  { id: "heron", name: "Heron", line: "Stands very still, then strikes.", skin: false },
  { id: "turtle", name: "Turtle", line: "Slow, steady, and always arrives.", skin: false },
  { id: "frog", name: "Frog", line: "Catches bugs. Actual bugs.", skin: false },
  { id: "boat", name: "Paper boat", line: "One folded sheet, surprisingly seaworthy.", skin: false },
];

/** Light to dark. The UI shows each as a swatch, never by name. */
export const SKIN_TONES: ReadonlyArray<SkinTone> = ["light", "medium-light", "medium", "medium-dark", "dark"];

export type Companion = { character: MascotCharacter; tone: SkinTone };

export const DEFAULT_COMPANION: Companion = { character: "ferryman", tone: "medium-light" };

const LOADERS: Record<MascotCharacter, () => Promise<{ default: MascotBody }>> = {
  ferryman: () => import("./crew/ferryman"),
  otter: () => import("./crew/otter"),
  heron: () => import("./crew/heron"),
  turtle: () => import("./crew/turtle"),
  frog: () => import("./crew/frog"),
  boat: () => import("./crew/boat"),
};

const KEY = "ferryman.companion";
const isCharacter = (v: unknown): v is MascotCharacter => CAST.some((c) => c.id === v);
const isTone = (v: unknown): v is SkinTone => SKIN_TONES.includes(v as SkinTone);

/** The stored pick, with anything unknown (an old or hand-edited value) back to the default. */
export function parseCompanion(raw: string | null): Companion {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<Companion> | null;
    return {
      character: isCharacter(v?.character) ? v.character : DEFAULT_COMPANION.character,
      tone: isTone(v?.tone) ? v.tone : DEFAULT_COMPANION.tone,
    };
  } catch {
    return DEFAULT_COMPANION;
  }
}

const hasStorage = typeof localStorage !== "undefined";
let companion = hasStorage ? parseCompanion(localStorage.getItem(KEY)) : DEFAULT_COMPANION;
const bodies = new Map<MascotCharacter, MascotBody>();
const failed = new Set<MascotCharacter>();
const loading = new Set<MascotCharacter>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Starts loading a companion's body; a no-op once it is loaded, loading or failed. */
export function preloadBody(id: MascotCharacter): void {
  if (bodies.has(id) || failed.has(id) || loading.has(id)) return;
  loading.add(id);
  LOADERS[id]().then(
    (m) => bodies.set(id, m.default),
    () => failed.add(id),
  ).finally(() => {
    loading.delete(id);
    emit();
  });
}

export function setCompanion(next: Partial<Companion>): void {
  companion = { ...companion, ...next };
  if (hasStorage) localStorage.setItem(KEY, JSON.stringify(companion));
  failed.delete(companion.character); // picking it again retries a chunk that failed
  preloadBody(companion.character);
  emit();
}

if (typeof window !== "undefined") {
  preloadBody(companion.character);
  // Another window of the app picked someone else.
  window.addEventListener?.("storage", (e) => {
    if (e.key !== KEY) return;
    companion = parseCompanion(e.newValue);
    preloadBody(companion.character);
    emit();
  });
}

export function useCompanion(): Companion {
  return useSyncExternalStore(subscribe, () => companion, () => DEFAULT_COMPANION);
}

/** A character's body sheets: null while its chunk loads, or when it failed. */
export function useBody(id: MascotCharacter): MascotBody | null {
  const read = () => bodies.get(id) ?? null;
  const body = useSyncExternalStore(subscribe, read, read);
  useEffect(() => preloadBody(id), [id]);
  return body;
}
