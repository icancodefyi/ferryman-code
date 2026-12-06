import { expect, test } from "vitest";
import { arrangeHandoff, type HandoffParts } from "./handoffContext.ts";

const parts = (over: Partial<HandoffParts> = {}): HandoffParts => ({ note: "NOTE", noteFits: true, decisions: "DECISIONS", prior: "PRIOR", coverage: "COVERAGE", ...over });
const chars = (text: string) => text.length;

test("everything goes in, in order, when there is room", () => {
  const out = arrangeHandoff(parts(), 1_000, chars);
  expect(out.text).toBe("NOTE\n\nDECISIONS\n\nPRIOR\n\nCOVERAGE");
  expect(out.included).toEqual({ note: true, decisions: true, prior: true });
});

test("the earlier conversation goes first when room is short; the note and decisions stay", () => {
  const bare = arrangeHandoff(parts({ prior: "P".repeat(100) }), 60, chars);
  expect(bare.text).toBe("NOTE\n\nDECISIONS\n\nCOVERAGE");
  expect(bare.included).toEqual({ note: true, decisions: true, prior: false });
});

test("a note that does not fit is left out and empty parts leave no gaps", () => {
  const out = arrangeHandoff(parts({ noteFits: false, prior: "" }), 1_000, chars);
  expect(out.text).toBe("DECISIONS\n\nCOVERAGE");
  expect(out.included).toEqual({ note: false, decisions: true, prior: false });
});
