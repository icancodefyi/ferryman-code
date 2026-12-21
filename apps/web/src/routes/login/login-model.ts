// The login screen's words and what it shows when. Kept apart from the screen so both can be tested.

import type { AppAuthStatus, LoginProvider } from "../../state/app-auth.ts";

export const PROVIDER_LABEL: Readonly<Record<LoginProvider, string>> = { github: "GitHub", google: "Google" };

export type LoginView = "starting" | "waiting" | "ways";

/** What the screen is on: starting while the runtime has not answered, waiting for the browser, or the ways in. */
export function loginView(status: AppAuthStatus | null): LoginView {
  if (status === null) return "starting";
  return status.pending ? "waiting" : "ways";
}

export interface LoginWords {
  readonly title: string;
  readonly desc: string;
}

/** The page's title and its grey line for a view. `provider` is the one a waiting sign-in is with. */
export function loginWords(view: LoginView, provider?: LoginProvider): LoginWords {
  if (view === "waiting") {
    const name = provider ? PROVIDER_LABEL[provider] : "your account";
    return {
      title: "Finish signing in in your browser",
      desc: `Ferryman Code opened your browser to sign in with ${name}. Once you finish there, this window moves on by itself.`,
    };
  }
  return {
    title: "Sign in to Ferryman Code",
    desc: "Switch between your coding agents without losing your place. Your chats and code stay on this computer.",
  };
}

/** The line under the buttons: what a sign-in keeps, said plainly. */
/** Where the sign-in lives: on this computer only (docs/login.md); Ferryman has no account server. */
export const KEEPS_LINE = "Your name, email and picture from GitHub or Google stay on this computer. Ferryman has no account server.";

/** A runtime message made fit to show: its own words, or a plain line when it said nothing readable. */
export const problemLine = (problem: string | null, status: AppAuthStatus | null): string | null => problem ?? status?.error ?? null;

/** "Ada Lovelace" for the account row, and her email under it when there is one. */
export const accountLine = (status: AppAuthStatus | null): { readonly name: string; readonly email: string | undefined } | null =>
  status?.signed_in && status.user ? { name: status.user.name, email: status.user.email } : null;
