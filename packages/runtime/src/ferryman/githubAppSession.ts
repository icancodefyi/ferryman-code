// The person's GitHub token from their Ferryman Code sign-in, for the GitHub credential layer (source-control-github
// GitHubCredentials: the first source for github.com). handlers.ts sets it once the sign-in exists; until then, and with
// no GitHub sign-in, it answers nothing and the other sources (Settings, GH_TOKEN, gh) are used.
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { GitHubAppSession } from "@ferryman/source-control-github/server/GitHubCredentials";

export const githubAppToken: { current: (() => Promise<string | null>) | null } = { current: null };

export const githubAppSessionLayer = Layer.succeed(
  GitHubAppSession,
  GitHubAppSession.of({
    token: Effect.promise(() => (githubAppToken.current === null ? Promise.resolve(null) : githubAppToken.current())),
  }),
);
