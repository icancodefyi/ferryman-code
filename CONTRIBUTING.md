# Contributing to Ferryman Code

Thank you for helping. This guide covers setup, the checks every change must pass, and how to open a pull request.
Read [AGENTS.md](AGENTS.md) for the repository's layout and architecture rules before a larger change.

## Before you start

- **Small fixes and documentation:** open a pull request directly.
- **New features or behaviour changes:** open an issue first, so we can agree on the approach before you write code.
- **Security issues:** do not open an issue. Follow [SECURITY.md](SECURITY.md).

## Set up

You need:

- Node.js 24.15 or newer
- pnpm 10 (the repository pins `pnpm@10.14.0`)
- macOS for running the desktop app; the runtime and interface tests run on any platform

```bash
git clone https://github.com/icancodefyi/ferryman-code.git
cd ferryman-code
pnpm install
pnpm --filter @ferryman/desktop dev     # the desktop app, with its local runtime
```

## Checks

Run these before you open a pull request:

```bash
pnpm typecheck                          # type-check every package
pnpm lint                               # lint
pnpm test:changed                       # tests for the files you changed
node scripts/verify-clean-room.mjs      # required: keeps the clean-room boundary
```

Run the full `pnpm test` when a change reaches more than one package. There is no CI: these checks are how a pull
request shows it is ready, so say in it which ones you ran.

## Writing a change

- **One logical change per pull request.** Split unrelated work into separate pull requests.
- **Add or update tests** with every behaviour change. Tests should describe what the product does, not how it is built.
- **Keep the clean-room rule.** Do not paste code from proprietary sources or from other products' private material. Say
  where a non-trivial idea came from in the pull request.
- **Keep licence notices.** Preserve `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.md`, and their attributions.
- **Do not commit secrets.** Keys, tokens and sign-in files stay out of the repository.

## Commits and branches

- Branch from `relay` (the release branch): `git switch -c fix/short-description relay`.
- Use Conventional Commits with a scope: `feat(web): add ...`, `fix(runtime): ...`, `test(runtime): ...`, `docs: ...`.
- Write the summary in the imperative, under 72 characters. Explain the why in the body.

## Opening a pull request

1. Push your branch to your fork and open a pull request against `relay`.
2. Fill in the pull request template: what changed, why, how you tested it, and any screenshots for interface changes.
3. Link the issue the change addresses.
4. Keep the pull request in draft until the checks pass.
5. A maintainer reviews it. Address the comments in new commits; we squash on merge.

## Code of conduct

Everyone who takes part in this project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
