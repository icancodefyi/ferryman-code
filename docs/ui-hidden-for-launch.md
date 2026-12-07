# What the launch hides from the person

The launch hides the Ferryman engine, Ferryman Cloud and the Chiefs from what the person sees. Their code stays in the repo
for now, and the clean-up that removes it comes after the launch. This doc lists what is hidden, how, what is still in the
code, and what is still open.

## How it is hidden

- `apps/web/src/launch/features.ts`: the `SHOWN` flags (`ferrymanEngine`, `cloud`, `automations`) and `engineShown`. Flip a flag to bring a
  part back.
- Settings: `apps/web/src/routes/settings/sections.ts` already drops these sections from the app and from ⌘K: Account, Plan,
  Ferryman MCP, Computers, Devices and Environments. An old link to one of them lands on the Settings home.
- Engines: `apps/web/src/state/runtime.tsx` keeps only the engines `engineShown` allows, so the `ferryman` engine is not offered
  in any picker.
- Routes and mounts: `/cloud/start` goes to New chat (`main.tsx`). The Offers card on first run (`routes/FirstRun.tsx`), the
  plan prompt in onboarding (`routes/onboarding/Onboarding.tsx`) and the plan prompt in Getting started
  (`shell/GettingStarted.tsx`) show only when `SHOWN.cloud` is on.
- Automations: its sidebar row is gone and its routes redirect to New chat (`main.tsx`, `shell/Sidebar.tsx`), behind
  `SHOWN.automations`.
- Chiefs: no nav entry, route, or capture window remains. The Chief first-run e2e step and the `ferryman-code://chief` link
  (now New chat) are removed too.

## Removed from the desktop app

- The Capture for the Chief window, its shortcut and its preload.
- The Chief dock and menu items, and the Go → Chief entry.
- The microphone permission for calls. Only clipboard, notifications and full screen are allowed.
- The Chief telemetry events.

## Still in the code (to remove after launch)

- **Ferryman engine**: `packages/provider-ferryman` (about 65 files), `packages/provider-caveman`, the `@caveman-ai/*`
  packages, `packages/runtime/src/router`, the credits and web keys (`web/`, `session-protocol/webKeys.ts`), and
  `ferrymanEngineLoad.ts`, which fails to load here because `@caveman-ai/agent/plugins` is missing.
- **Ferryman Cloud**: `packages/runtime/src/cloudLink` (about 219 files), and the session handlers that use it: devices,
  environments, cloud sign-in, cloud sync, plans and billing, and Cloud computers. About 134 runtime and desktop files outside
  it import it.
- **Chief leftovers in the runtime**: comments and fixture names in `session-protocol/handlers.ts`, `protocol.ts`, the
  automations runner and the memory service.
- **Web components only a browser window uses**: the Cloud start page, the web plan card (`components/WebStartCard.tsx`) and
  the "In Cloud" place glyphs in the sidebar. They stay hidden as long as no Cloud computer exists.

## Decided

- **Stays visible:** Memory, Plugins (including the curated catalog, which ships inside the app, and GitHub marketplaces added
  by URL, which the runtime fetches locally), Review and GitHub (on this Mac the GitHub login stays on the Mac:
  `cloudLink/credentialRule.ts` `onYourMac`).
- **Hidden:** Automations (its runner runs on the Ferryman engine). Environments and Devices (they are Cloud computers and
  remote control, which need Ferryman's service).

## Open questions

- **Connector sign-ins on the Mac** (Slack, Linear and the like): on a Cloud computer their sign-in goes through Cloud's
  connector proxy. On this Mac it needs checking before launch.
- **Ferryman's own GitHub app** versus the GitHub login the app already has for sign-in: which one reads pull requests?
- **`ferryman-code://chief`.** Should it keep going to New chat, or be dropped?
