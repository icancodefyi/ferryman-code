// The stills Settings shows for the paintings (assets/paintings). A new or changed painting needs its picture made:
//   VITE_WRITE_STILLS=1 npx vitest run --config vitest.browser.config.ts src/wallpaper/stills.browser.test.ts
import { commands } from "vitest/browser";
import { expect, test } from "vitest";
import { PAINTINGS } from "./paintings.ts";
import { thumbOf } from "./Wallpaper.tsx";

const STILLS = import.meta.glob<string>("../assets/paintings/*.webp", { eager: true, query: "?url", import: "default" });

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
  }
}, 60_000);

test.skipIf(import.meta.env.VITE_WRITE_STILLS)("every painting has its still, so Settings compiles nothing", () => {
  const made = Object.keys(STILLS).map((file) => file.replace(/^.*\/|\.webp$/g, "")).sort();
  expect(made).toEqual(PAINTINGS.map((p) => p.id).sort());
});
