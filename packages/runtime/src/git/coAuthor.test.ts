import { describe, expect, it } from "vitest";
import { FERRYMAN_CO_AUTHOR, FERRYMAN_PR_FOOTER, coAuthorOn, withCoAuthor, withPrFooter } from "./coAuthor.ts";

describe("withCoAuthor", () => {
  it("adds the trailer after a blank line, once", () => {
    const once = withCoAuthor("fix: retry storms\n");
    expect(once).toBe(`fix: retry storms\n\n${FERRYMAN_CO_AUTHOR}`);
    expect(withCoAuthor(once)).toBe(once);
  });

  it("joins an existing trailer block and keeps the user's own trailers", () => {
    const message = "feat: x\n\nWhy it matters.\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";
    expect(withCoAuthor(message)).toBe(`${message}\n${FERRYMAN_CO_AUTHOR}`);
  });

  it("never mistakes a subject or a prose paragraph for trailers", () => {
    expect(withCoAuthor("docs: note: this")).toBe(`docs: note: this\n\n${FERRYMAN_CO_AUTHOR}`);
    expect(withCoAuthor("feat: x\n\nSee the issue.")).toBe(`feat: x\n\nSee the issue.\n\n${FERRYMAN_CO_AUTHOR}`);
  });
});

describe("withPrFooter", () => {
  it("appends the footer once, or stands alone in an empty body", () => {
    expect(withPrFooter(undefined)).toBe(FERRYMAN_PR_FOOTER);
    const body = withPrFooter("Summary\n");
    expect(body).toBe(`Summary\n\n${FERRYMAN_PR_FOOTER}`);
    expect(withPrFooter(body)).toBe(body);
  });
});

describe("coAuthorOn", () => {
  // Ferryman: off unless the setting says true, so commits and PRs credit nobody by default.
  it("is off unless the setting says true", () => {
    expect(coAuthorOn(undefined)).toBe(false);
    expect(coAuthorOn("{}")).toBe(false);
    expect(coAuthorOn('{"git_co_author":true}')).toBe(true);
    expect(coAuthorOn('{"git_co_author":false}')).toBe(false);
  });
});
