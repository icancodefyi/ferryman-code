// The stills Settings shows for the paintings (assets/paintings). A new or changed painting needs its picture made:
//   VITE_WRITE_STILLS=1 npx vitest run --config vitest.browser.config.ts src/wallpaper/stills.browser.test.ts
import { commands } from "vitest/browser";
import { expect, test } from "vitest";
import { asPictures, PAINTINGS, type Painting } from "./paintings.ts";
import { createRenderer } from "./shader.ts";
import { createSwarm } from "./swarm.ts";
import { glyphAtlas } from "./tiles.ts";
import { thumbOf } from "./Wallpaper.tsx";

const STILLS = import.meta.glob<string>("../assets/paintings/*.webp", { eager: true, query: "?url", import: "default" });

/** The painting itself at a window's size, unlimited: the reading limit and the effects go over it when it is shown. */
function picture(painting: Painting): string {
  const canvas = Object.assign(document.createElement("canvas"), { width: 1920, height: 1200 });
  const made = createRenderer(canvas, painting.glsl);
  if ("error" in made) throw new Error(made.error);
  made.setImage(null);
  const pixel = painting.pixel ?? 1;
  Object.assign(canvas, { width: 1920 / pixel, height: 1200 / pixel });
  if (painting.life) {
    const swarm = createSwarm(painting.life, 7);
    swarm.resize(1920, 1200);
    for (let i = 0; i < 60; i++) swarm.step(0.05);
    made.setGlyphs(glyphAtlas());
    made.setTiles(swarm.tiles());
  }
  const none = { effect: 0 as const, grain: 1, amount: 0, brightness: 1, blur: 0, dim: 0, fade: 0 };
  made.draw({ time: 40, ...none, panel: [0.07, 0.07, 0.075], limit: 1, inkLight: true }, 1 / pixel);
  const out = Object.assign(document.createElement("canvas"), { width: 1920, height: 1200 });
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = pixel === 1;
  ctx.drawImage(canvas, 0, 0, 1920, 1200);
  made.dispose(true);
  return out.toDataURL("image/webp", 0.82).split(",")[1]!;
}

test.runIf(import.meta.env.VITE_WRITE_STILLS)("writes every painting's still", async () => {
  for (const painting of PAINTINGS) {
    // Under another id: its own would answer with the picture being replaced.
    const image = new Image();
    image.src = thumbOf({ ...painting, id: `${painting.id}:fresh` });
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: 296, height: 148 });
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    const data = canvas.toDataURL("image/webp", 0.86).split(",")[1]!;
    await commands.writeFile(`src/assets/paintings/${painting.id}.webp`, data, "base64");
    await commands.writeFile(`src/assets/paintings/full/${painting.id}.webp`, picture(painting), "base64");
  }
}, 60_000);

test.skipIf(import.meta.env.VITE_WRITE_STILLS)("every painting has its still, so Settings compiles nothing", () => {
  const made = Object.keys(STILLS).map((file) => file.replace(/^.*\/|\.webp$/g, "")).sort();
  expect(made).toEqual(PAINTINGS.map((p) => p.id).sort());
  // Windows draws none of them.
  for (const p of asPictures(PAINTINGS)) expect([p.id, Boolean(p.picture), p.moves, p.life]).toEqual([p.id, true, false, undefined]);
});
