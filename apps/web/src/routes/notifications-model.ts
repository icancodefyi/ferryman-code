// Where a GitHub notification opens. A pull request of one of the person's own projects opens in Review, inside the
// app; everything else (an issue, a CI run, a release, a pull request in a repository that is not a project here) opens
// on GitHub in their browser, where their login and the page's full set of tools are.
import { prFromUrl, prPath, type PrProject } from "./review/model.ts";

export function inAppPath(item: { readonly type: string; readonly url: string }, projects: ReadonlyArray<PrProject>): string | null {
  if (item.type !== "PullRequest") return null;
  const address = prFromUrl(item.url, projects);
  // `repo` is set when the pull request is in another repository than the project's own: that one stays on GitHub.
  return address !== null && address.repo === undefined ? prPath(address) : null;
}
