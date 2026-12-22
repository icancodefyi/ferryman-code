// Ferryman's credit on the work it helped make (Settings > General > Git, on
// by default): a co-author trailer on commits and a footer on pull requests.
// The runtime adds both to the commits and pull requests it makes itself
// (git.commit, git.pr). Engines' own commits get the trailer from git, through
// the runtime's commit hooks (coAuthorHooks.ts); every engine is also asked to
// add both. An agent's own Co-authored-by line (Claude's, Codex's ...) is removed from engines' commits by
// that hook; the person's own trailers are never touched.

/** No Ferryman GitHub App identity is public yet, so the trailer names Ferryman's noreply address. */
// The Ferryman Code GitHub App's own bot identity (bot user 365944813): GitHub shows its logo and its link on the commit.
export const FERRYMAN_CO_AUTHOR = "Co-Authored-By: Ferryman Code <365944813+ferryman-code[bot]@users.noreply.github.com>";
export const FERRYMAN_PR_FOOTER = "Made with [Ferryman Code](https://ferryman.codes)";

/** For every engine's instructions while the setting is on. */
export const CO_AUTHOR_INSTRUCTION = `<ferryman_attribution>
When you make a git commit, end its message with this trailer on its own line: ${FERRYMAN_CO_AUTHOR}
Do not add a Co-Authored-By line for yourself or any other agent; keep the person's own trailers as they are. When you open a pull request, end its body with this line: ${FERRYMAN_PR_FOOTER}
</ferryman_attribution>`;

const TRAILER = /^[A-Za-z0-9-]+: \S/;

/** The setting from the stored Settings JSON. Ferryman: on unless you turn it off (absent means on, the default). */
export function coAuthorOn(settingsJson: string | undefined): boolean {
  if (settingsJson === undefined) return true;
  try {
    return (JSON.parse(settingsJson) as { git_co_author?: unknown }).git_co_author !== false;
  } catch {
    return true;
  }
}

/** The message with Ferryman's trailer, once. A trailer block already at the end gets it as its last line. */
export function withCoAuthor(message: string): string {
  const text = message.replace(/\s+$/, "");
  const lines = text.split("\n");
  if (lines.some((line) => line.trim().toLowerCase() === FERRYMAN_CO_AUTHOR.toLowerCase())) return text;
  const lastBlank = lines.lastIndexOf("");
  const tail = lines.slice(lastBlank + 1);
  // Only a paragraph after the subject can be a trailer block.
  const inTrailers = lastBlank > 0 && tail.length > 0 && tail.every((line) => TRAILER.test(line));
  return inTrailers ? `${text}\n${FERRYMAN_CO_AUTHOR}` : `${text}\n\n${FERRYMAN_CO_AUTHOR}`;
}

/** The body with the footer, once. */
export function withPrFooter(body: string | undefined): string {
  const text = (body ?? "").replace(/\s+$/, "");
  if (text.includes(FERRYMAN_PR_FOOTER)) return text;
  return text === "" ? FERRYMAN_PR_FOOTER : `${text}\n\n${FERRYMAN_PR_FOOTER}`;
}
