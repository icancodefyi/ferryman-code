import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CAST, DEFAULT_COMPANION, parseCompanion, type MascotBody } from "./cast";
import boat from "./crew/boat";
import ferryman from "./crew/ferryman";
import frog from "./crew/frog";
import heron from "./crew/heron";
import otter from "./crew/otter";
import turtle from "./crew/turtle";
import { Mascot } from "./Mascot";
import { MASCOT_POSES, type MascotCharacter, type MascotPose } from "./poses";

const generated: Record<MascotCharacter, MascotBody> = { ferryman, otter, heron, turtle, frog, boat };

describe("parseCompanion", () => {
  // The last one is a character of an older version.
  it.each([null, "", "{", "[]", "42", '{"character":"robot","tone":"green"}', '{"character":"elder"}'])("falls back to the ferryman for %j", (raw) => {
    expect(parseCompanion(raw)).toEqual(DEFAULT_COMPANION);
  });

  it("keeps a known pick and resets only the part it does not know", () => {
    expect(parseCompanion('{"character":"frog","tone":"dark"}')).toEqual({ character: "frog", tone: "dark" });
    expect(parseCompanion('{"character":"otter","tone":"blue"}')).toEqual({ character: "otter", tone: DEFAULT_COMPANION.tone });
  });
});

describe("the crew's drawings", () => {
  it.each(CAST)("$id: every pose in its frame budget, a blink, skin only if toned", ({ id, skin }) => {
    const body = generated[id];
    expect(Object.keys(body).sort()).toEqual(Object.keys(MASCOT_POSES).sort());
    for (const [pose, sheet] of Object.entries(body)) {
      const { frames } = MASCOT_POSES[pose as MascotPose];
      const drawn = new Set<number>();
      for (const [, d] of [...sheet.paths, ...(sheet.blink ?? [])]) {
        for (const [, x, y, n] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
          expect(Number(x) + Number(n), `${id}/${pose} draws past its last frame`).toBeLessThanOrEqual(frames * 24);
          expect(Number(y)).toBeLessThan(24);
          drawn.add(Math.floor(Number(x) / 24));
        }
      }
      expect(drawn.size, `${id}/${pose} has an empty frame`).toBe(frames);
    }
    expect(body.idle.blink?.length).toBeGreaterThan(0);
    const tokens = Object.values(body).flatMap((s) => s.paths.map(([t]) => t));
    expect(tokens.some((t) => t.startsWith("skin"))).toBe(skin);
  });
});

describe("Mascot", () => {
  it("puts a skin tone on the body and never on the bust (the app's mark)", () => {
    expect(renderToStaticMarkup(<Mascot tone="dark" />)).toContain("px-skin-dark");
    expect(renderToStaticMarkup(<Mascot tone={DEFAULT_COMPANION.tone} />)).not.toContain("px-skin-");
    expect(renderToStaticMarkup(<Mascot cut="bust" tone="dark" />)).not.toContain("px-skin-");
  });

  it("holds a companion's space, empty, until its sheet has loaded", () => {
    const html = renderToStaticMarkup(<Mascot character="turtle" scale={2} />);
    expect(html).toContain("--px-w:24");
    expect(html).not.toContain("<svg");
  });
});
