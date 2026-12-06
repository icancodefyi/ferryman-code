# Signing in to Ferryman Code

Ferryman Code asks people to sign in with GitHub or Google before it opens, on every launch, so it knows who uses it. The
accounts live on a [Better Auth](https://www.better-auth.com) server that Ferryman Code's owner runs. This repo has the app's side
of it, and no server: the few routes the server needs are listed below.

## What a person sees

- With a sign-in server set and nobody signed in, the app shows only the login: **Continue with GitHub** and **Continue with
  Google**. Nothing of the app is behind it.
- A choice opens the server's sign-in in the browser. The window says "Finish signing in in your browser" and moves on by itself
  when the browser has finished (**Open it again** and **Use another way** are there if it does not).
- Settings > General shows who is signed in and has **Sign out**, which signs out here and on the server. The login is back.
- The session is kept on this computer and checked with the server on every start. A session the server ended signs out. A server
  that cannot be reached does not: the app keeps working offline for 14 days since the last good check.
- With **no** server set (a fork, a development build) none of this shows and nobody is asked to sign in.

## Turning it on

Set the server's address in `apps/desktop/auth.json`, which ships inside the app, then build:

```json
{ "url": "https://auth.example.com" }
```

It must be `https`, except `http://localhost` for development. For development, `FERRYMAN_AUTH_URL=http://localhost:3000 pnpm
--filter @ferryman/desktop dev` does the same without editing the file. Empty means no sign-in is asked for.

## What the server has to do

The app asks four things of it, and nothing else:

| | Route | What |
|---|---|---|
| browser | `GET /desktop/login?provider=github\|google&port=N&state=S` | Starts the social login. When it succeeds, redirect the browser to `http://127.0.0.1:N/callback?code=C&state=S`, with `S` unchanged. |
| app | `POST /desktop/exchange` `{ "code": C }` | Answers `{ "token": T }` once, for a code made in the last two minutes; any other code is `400`. |
| app | `GET /api/auth/get-session` with `Authorization: Bearer T` | Better Auth's own route, with the `bearer` plugin: `{ user, session }`, or `null` / `401` once the session ended. |
| app | `POST /api/auth/sign-out` with `Authorization: Bearer T` | Better Auth's own route. |

You also create the two OAuth apps and give them these redirect addresses:

- GitHub: `https://auth.example.com/api/auth/callback/github`
- Google: `https://auth.example.com/api/auth/callback/google`

### A sketch of the three routes

This is a sketch for a Hono server, **not run against a real Better Auth server**: two details need checking against your Better Auth
version, marked below.

```ts
const codes = new Map<string, { token: string; expires: number }>(); // one process; use your database for several

app.get("/desktop/login", async (c) => {
  const { provider, port, state } = c.req.query();
  if (!["github", "google"].includes(provider ?? "") || !/^\d{2,5}$/.test(port ?? "") || !state) return c.text("Bad request", 400);
  const res = await auth.api.signInSocial({
    body: { provider, callbackURL: `/desktop/done?port=${port}&state=${encodeURIComponent(state)}` },
    headers: c.req.raw.headers,
    asResponse: true,
  });
  const { url } = await res.clone().json();
  const redirect = new Response(null, { status: 302, headers: { location: url } });
  for (const cookie of res.headers.getSetCookie()) redirect.headers.append("set-cookie", cookie); // the state cookie
  return redirect;
});

app.get("/desktop/done", async (c) => {
  const { port, state } = c.req.query();
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.text("Sign-in did not finish", 401);
  const code = randomBytes(32).toString("base64url");
  // CHECK: the token the app presents as `Authorization: Bearer` must be the one the bearer plugin accepts. In Better Auth
  // that is the signed session token (the `set-auth-token` header of a session response), which may not be `session.session.token`.
  codes.set(code, { token: session.session.token, expires: Date.now() + 120_000 });
  return c.redirect(`http://127.0.0.1:${port}/callback?code=${code}&state=${encodeURIComponent(state ?? "")}`);
});

app.post("/desktop/exchange", async (c) => {
  const { code } = await c.req.json();
  const entry = codes.get(code);
  codes.delete(code); // one use
  return entry && entry.expires > Date.now() ? c.json({ token: entry.token }) : c.json({ error: "bad code" }, 400);
});
```

Also: `plugins: [bearer()]`, and CHECK that `http://127.0.0.1` is not needed in `trustedOrigins`: the redirect above is a plain
redirect, not a Better Auth callback, so it should not be.

## How it is kept safe

- The app listens on `127.0.0.1` on a random port for one request, only for the `state` it made, and closes after it or after five
  minutes. A request whose `Host` is not that address (a web page aimed at it) is refused, and so is a wrong `state`.
- The browser carries a one-time **code**, never the session token. The app exchanges it directly with the server.
- The token is sent only as a bearer header, to the sign-in server, and is never logged, never in a URL, and never in an answer to the
  page (`auth.status` has no token).
- The session is kept in the runtime's own store on this computer. It is not in the macOS Keychain yet.

## What is not here

- **Telemetry** (how many people use it) is not done. The telemetry that is in the app still points at Caveman AI's server and is
  replaced separately.
- Email sign-in, and anything that checks a person's plan: the login only says who they are.
- The line under the buttons ("We keep your name, email and avatar…", `login-model.ts`) says what a default Better Auth server stores.
  Make it say what yours does.

## Where it lives

`packages/runtime/src/ferryman/appAuth.ts` (the sign-in and the session, tested against a stand-in server in `appAuth.test.ts`),
the `auth.*` methods of the Session Protocol, `apps/web/src/routes/login/` (the screen and its words), the gate at the top of
`FirstRunGate` (`routes/FirstRun.tsx`), and `apps/desktop/src/authConfig.ts` (the address).
