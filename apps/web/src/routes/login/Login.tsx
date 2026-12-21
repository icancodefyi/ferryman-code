// The login: shown before anything else, on every launch, while a way to sign in is set up and this person has not signed in
// (docs/login.md). Continue with Google or GitHub opens that provider's sign-in; this window moves on by itself
// when the browser has finished. The page's layout is the first run's: the name and the ways in on the left, a picture on
// the right that a narrow window drops.

import { Button } from "@ferryman/ui/components/button";
import { BrandMark } from "@ferryman/ui/icons/brand";
import type { ReactNode } from "react";
import type { AppAuth, LoginProvider } from "../../state/app-auth.ts";
import art from "./login-art.webp";
import { KEEPS_LINE, loginView, loginWords, problemLine, PROVIDER_LABEL } from "./login-model.ts";

export function Login({ auth }: { auth: AppAuth }) {
  const view = loginView(auth.status);
  const waiting = auth.status?.pending;
  const words = loginWords(view, waiting?.provider);
  const problem = problemLine(auth.problem, auth.status);
  const off = view !== "ways";
  const way = (provider: LoginProvider) => void auth.begin(provider);

  return (
    <div className="dashboard-scope relative flex h-full min-h-0 flex-col bg-background text-foreground">
      {/* The window's own bar: it drags the window, and the traffic lights keep their row above the name. */}
      <div aria-hidden className="window-drag absolute inset-x-0 top-0 z-10 h-11" />
      <div className="flex min-h-0 flex-1 gap-3 p-3">
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-8 pb-6 pt-12 md:max-w-[500px] lg:px-12">
          <div className="flex items-center gap-2.5">
            <img src="./icon-192.png" alt="" width={28} height={28} className="size-7 rounded-[7px]" />
            <span className="text-[17px] font-medium tracking-[-0.01em]">Ferryman Code</span>
          </div>
          {/* The words and the ways in, together in the middle of the column. */}
          <div className="my-auto w-full max-w-[380px] py-12">
            <div key={words.title} className="animate-in fade-in duration-200 ease-snap">
              <h1 tabIndex={-1} className="text-balance text-[38px] font-medium leading-[1.1] tracking-[-0.025em] outline-none">
                {words.title}
              </h1>
              <p className="mt-4 text-pretty text-[15px] leading-6 text-muted-foreground">{words.desc}</p>
              {waiting?.code ? (
                <p className="mt-6 select-all font-mono text-[28px] font-medium tracking-[0.18em] text-foreground" aria-label={`Your code: ${waiting.code}`}>
                  {waiting.code}
                </p>
              ) : null}
            </div>
            <div className="mt-9">
              {view === "waiting" ? (
                <div className="-ml-3 flex gap-1">
                  <Button variant="ghost" onClick={auth.reopen}>
                    Open it again
                  </Button>
                  <Button variant="ghost" onClick={() => void auth.cancel()}>
                    Use another way
                  </Button>
                </div>
              ) : (
                <div className="flex w-full flex-col gap-2.5">
                  <Button size="lg" className="w-full" disabled={off} onClick={() => way("github")}>
                    <BrandMark name="github" size={16} />
                    Continue with {PROVIDER_LABEL.github}
                  </Button>
                  <Button size="lg" variant="secondary" className="w-full" disabled={off} onClick={() => way("google")}>
                    <GoogleMark />
                    Continue with {PROVIDER_LABEL.google}
                  </Button>
                </div>
              )}
              {view === "starting" ? (
                <p role="status" className="mt-3 text-[12.5px] text-muted-foreground">
                  Starting Ferryman…
                </p>
              ) : null}
              {problem ? <Problem text={problem} /> : null}
            </div>
          </div>
          <p className="max-w-[380px] text-[12px] leading-[18px] text-[hsl(var(--subtle-foreground))]">{KEEPS_LINE}</p>
        </div>
        <div aria-hidden className="relative hidden min-w-0 flex-[1.3] overflow-hidden rounded-2xl bg-[#0a0d18] md:block">
          <img src={art} alt="" className="size-full object-cover object-center" />
        </div>
      </div>
    </div>
  );
}

function Problem({ text }: { text: string }): ReactNode {
  return (
    <p role="alert" className="mt-3 text-[12.5px] text-destructive">
      {text}
    </p>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width={16} height={16} aria-hidden className="shrink-0">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.7-.4-3.9z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.7-.4-3.9z" />
    </svg>
  );
}
