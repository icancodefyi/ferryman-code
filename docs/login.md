# Signing in to Ferryman Code

Ferryman Code asks people to sign in with Google or GitHub before it opens, on every launch. Each provider is signed in to
directly. Each sign-in is then registered with Ferryman's website, so we know who uses Ferryman Code (see
[How it works](#how-it-works)).

## What a person sees

- With a way to sign in set up and nobody signed in, the app shows only the login: **Continue with Google** and **Continue with
  GitHub**. Nothing of the app is behind it.
- Google opens its sign-in in the browser; the window moves on by itself when the browser has finished. GitHub shows a code
  (**Open it again** opens GitHub's page to enter it) and moves on when GitHub has it.
- Settings > General shows who is signed in and has **Sign out**, which also revokes the Google credential. The login is back.
- The sign-in is kept on this computer and checked with its provider on every start. A provider that says the sign-in ended signs
  out. A provider that cannot be reached does not: the app keeps working offline for 14 days since the last good check.
- With **no** credentials set up (a fork, a development build), none of this shows and nobody is asked to sign in.

## The credentials

The app reads them from `apps/desktop/auth.json`, which is **git-ignored and never committed**. A packaged app ships a copy in its
resources (scripts/package.mjs). `auth.example.json` shows the shape:

```json
{
  "google": { "client_id": "<id>.apps.googleusercontent.com", "client_secret": "<secret>" },
  "github": { "client_id": "<GitHub OAuth app client id>" }
}
```

`FERRYMAN_AUTH_FILE` points the app at another file, for development. Either provider can be left out; with neither, no login.

### Setting up each provider

- **Google** (the Google Cloud console, OAuth client of type *Desktop app*): the client id and secret from its JSON file. A desktop
  client accepts any loopback port, so nothing else needs registering.
  - The consent screen is named *Ferryman Code*, with the logo `design/logo/google-consent-logo-120.png` (Google wants 120 px).
  - It is in *Testing*: only the test users you add can sign in, and the refresh token lasts seven days, after which people sign in
    again. Before launch, move it to *In production*.
  - Going to production asks for a home page, a privacy policy and terms of service, each a public link on a domain you verify
    under *Authorized domains*. The app has none of these yet: they must exist before you publish.
  - Uploading a logo means Google verifies the app before it is shown to others. The basic scopes used here (openid, email,
    profile) need no security review.
- **GitHub** (Settings > Developer settings > OAuth Apps): create one, turn on **Enable Device Flow**, and copy its client id. The
  client secret is not needed for the device flow.

## How it works

- **Google**: the app listens on `127.0.0.1` on a random port for one request, opens Google's sign-in with a PKCE challenge and a
  nonce, and receives the code at that address. It checks the state and the address the request came to (a web page cannot aim a
  request at it), exchanges the code with its verifier, and reads the identity from the ID token Google sent over TLS, checking its
  nonce, audience and issuer. The refresh token is what the sign-in is kept and checked with.
- **GitHub**: the device flow. The app asks GitHub for a code, shows it, and polls GitHub until the person has entered it (or
  refuses, or time runs out). The access token is kept and checked against `/user`.
- **Registration**: each sign-in is registered with the website. The app POSTs the provider (`github` or `google`), the credential
  (GitHub's access token, or Google's ID token from the code exchange), the app version and the platform to the website's
  `/api/signins`. The website checks the credential with the provider once, takes the name, email, picture and account id from
  it, and keeps those with the app version and platform. It never keeps the credential. A new sign-in is registered at once; a
  start check that finds the sign-in still good registers it again only if the last registration was more than 24 hours ago, so
  active people are counted about once a day. Sign-out registers nothing. A registration that does not go through (offline, or the
  website says no) is dropped: it is not retried, and it never holds up or undoes a sign-in. `FERRYMAN_SIGNINS_URL` points the app
  at another address, for development; only HTTPS is used, or a loopback address.

The credential is kept in the runtime's own store on this computer. It is never logged and never put in a URL the app builds. It
goes to its own provider, and once per registration to the website above, which checks it and does not keep it. `auth.status`
carries no credential.

## What is not here

- **Telemetry** (how many people use it, beyond the sign-in registration above) is not done. Packaged builds send nothing until a receiver is named; the Caveman AI
  address that was there is removed.
- Email sign-in, and any plan check: the login only says who the person is.
- The credential is not in the macOS Keychain yet.

## Where it lives

`packages/runtime/src/ferryman/appAuth.ts` (both providers, tested against stand-in endpoints in `appAuth.test.ts`), `packages/runtime/src/ferryman/signinRegistry.ts` (the
registration, tested in `signinRegistry.test.ts`), the `auth.*`
methods of the Session Protocol, `apps/web/src/routes/login/` (the screen and its words), the gate at the top of `FirstRunGate`
(`routes/FirstRun.tsx`), and `apps/desktop/src/authConfig.ts` (where the file is).
