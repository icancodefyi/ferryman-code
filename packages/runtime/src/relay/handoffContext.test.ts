import { expect, test } from "vitest";
import { arrangeHandoff, type HandoffParts } from "./handoffContext.ts";

const parts = (over: Partial<HandoffParts> = {}): HandoffParts => ({ note: "NOTE", noteFits: true, decisions: "DECISIONS", prior: "PRIOR", repoMap: "MAP", coverage: "COVERAGE", ...over });
const chars = (text: string) => text.length;

test("everything goes in, in order, when there is room", () => {
  const out = arrangeHandoff(parts(), 1_000, chars);
  expect(out.text).toBe("NOTE\n\nDECISIONS\n\nPRIOR\n\nMAP\n\nCOVERAGE");
  expect(out.included).toEqual({ note: true, decisions: true, prior: true, map: true });
});

test("the map goes first when room is short, then the earlier conversation; the note and decisions stay", () => {
  const noMap = arrangeHandoff(parts({ repoMap: "M".repeat(100) }), 120, chars);
  expect(noMap.included).toEqual({ note: true, decisions: true, prior: true, map: false });
  const bare = arrangeHandoff(parts({ repoMap: "M".repeat(100), prior: "P".repeat(100) }), 60, chars);
  expect(bare.text).toBe("NOTE\n\nDECISIONS\n\nCOVERAGE");
  expect(bare.included).toEqual({ note: true, decisions: true, prior: false, map: false });
});

test("a note that does not fit is left out and empty parts leave no gaps", () => {
  const out = arrangeHandoff(parts({ noteFits: false, prior: "", repoMap: "" }), 1_000, chars);
  expect(out.text).toBe("DECISIONS\n\nCOVERAGE");
  expect(out.included).toEqual({ note: false, decisions: true, prior: false, map: false });
});
