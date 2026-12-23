# Updates: how Ferryman Code ships and updates itself

How a new version of Ferryman Code reaches people who already have it: where the files live, how the app finds and installs an update, and the steps to publish one.

## Summary

- **Mac:** the app installs its own updates. No Apple Developer ID is needed. When a newer version is on the feed, a dialog shows the version and its release notes. **Update now** downloads the zip, checks its SHA-512 against the feed, installs it and relaunches. Nothing installs without that click.
- **Windows:** electron-updater (the NSIS installer), unchanged. It downloads in the background and installs on quit or with **Restart to update**.
- **Feed:** static files on the VPS, served by Caddy at `https://tryferryman.com/updates/code/<platform>/`.
- **Publishing:** `apps/desktop/scripts/release.mjs` checks a build against its feed file and uploads it.
- **0.1.0 cannot update itself.** It was built with no feed. Its users install the next version by hand once. Every later version updates from inside the app.

## The Mac update, step by step

Code: `apps/desktop/src/updates/DesktopUpdates.ts` (Mac path) and `apps/desktop/src/updates/macUpdate.ts` (helpers). Dialog: `apps/web/src/updates/UpdateDialog.tsx`.

1. **Check:** 15 seconds after start, then every 6 hours, the app reads `latest-mac.yml` from its feed (the URL is in `<app>/Contents/Resources/app-update.yml`, written at build time). It never calls Squirrel.Mac or electron-updater's check on Mac.
2. **Offer:** if the feed's version is newer than the running app and on the channel picked (Stable or Nightly), the status becomes `available`. The dialog opens on any screen, sign-in and first run included, with the release notes from the feed. **Later** hides it for that version.
3. **Download (on click only):** the zip is downloaded with Node's own http/https client (not `fetch`: undici stalled large downloads, see "Known issues"). HTTPS only; plain HTTP is accepted only from `127.0.0.1` or `localhost`, for local tests. A wrong size, a cut-off transfer or a SHA-512 that does not match the feed deletes the download and installs nothing.
4. **Unpack:** `ditto -x -k` into `<userData>/mac-update/`. The zip must contain `Ferryman Code.app`.
5. **Install:** a small shell helper (`<userData>/install-update.sh`) starts, detached. The app quits. The helper waits for it to exit, then:
   - moves the installed app to the Trash as `Ferryman Code <old version> <time>.app` (nothing is deleted),
   - moves the new app into the same place,
   - clears the download quarantine flag,
   - opens the new app.
   If any step fails, the old app stays where it was.
6. **Never on quit:** quitting without clicking **Update now** installs nothing.

What an update never touches: chats, settings, sign-in and history live in `~/.ferryman-code` and `~/Library/Application Support/Ferryman Code`, outside the app bundle. Only the bundle is replaced.

Before installing, the app checks that it runs from an `.app`, that the Trash exists and that it can write to the app's folder. Otherwise it says why and changes nothing.

## Where the files live on the VPS

```
/var/www/ferryman-releases/
  Ferryman-Code-<version>-arm64.dmg       # downloads for people, at https://tryferryman.com/releases/<file>
  updates/code/
    mac/          latest-mac.yml, Ferryman-Code-<version>-arm64.zip (+ .blockmap)
    win/          latest.yml, Ferryman-Code-Setup-<version>-x64.exe (+ .blockmap)
    nightly/mac/  nightly/win/   (same layout, for the Nightly channel)
```

Caddy (`/etc/caddy/Caddyfile`, the `tryferryman.com` block):

- `/releases/*`: downloads, `Content-Disposition: attachment`, cached for a year.
- `/updates/*`: the feed. `.yml` files are `no-cache, must-revalidate` (so a new version is seen at once); other files cache for a day.

`/root/ferryman-publish-feed.sh <stable|nightly> <mac|win> <dir>` copies a release into the feed, keeps the previous `latest*.yml` as `.prev`, and refuses to overwrite an existing version file.

## Publishing a release

1. Pick the version (semver, higher than the last). Write `releases/<version>.md` (its notes become the dialog's "What's new") and add it to `CHANGELOG.md`.
2. Commit, tag `v<version>` and push.
3. Build on the Mac:
   ```
   cd apps/desktop
   FERRYMAN_APP_VERSION=<version> node scripts/package.mjs --public
   ```
   `--public` is the build for people without a Developer ID: the public feed and no test overrides (a build without it is a test build, which `release.mjs` refuses). With a Developer ID, use `--release` instead; for a stable identity without one, see "Stable signing without a Developer ID". This writes the DMG, the ZIP and `latest-mac.yml` (with the notes from `releases/<version>.md`) to `apps/desktop/release/`.
4. Smoke test: `node scripts/smoke-test.mjs --app "release/mac-arm64/Ferryman Code.app/Contents/MacOS/Ferryman Code"`.
5. Dry run, then publish:
   ```
   node scripts/release.mjs --version <version> --dry-run
   SSHPASS=... node scripts/release.mjs --version <version>
   ```
   It checks the files, the SHA-512 and size in `latest-mac.yml`, refuses a test build, refuses to overwrite an existing version on the VPS, uploads the feed file last, and reads it back from the public URL.
6. Publish the GitHub release with the same notes and files, and point the website's download button at the new DMG.

## Testing an update on this Mac (without touching your own install)

A test build reads a local feed and runs from a scratch folder with its own data:

```
cd apps/desktop
FERRYMAN_APP_VERSION=0.1.0 FERRYMAN_UPDATE_FEED_URL=http://127.0.0.1:8099/code/mac node scripts/package.mjs
```

Serve a feed folder with a newer zip and its `latest-mac.yml` on port 8099, copy the built app to a scratch folder, and start it with:

```
HOME=<scratch>/home FERRYMAN_TEST_USER_DATA=<scratch>/data FERRYMAN_NO_MOVE=1 FERRYMAN_TEST_MOCK_KEYCHAIN=1 \
  "<scratch>/install/Ferryman Code.app/Contents/MacOS/Ferryman Code"
```

These switches work only in test builds (not `--release`):

| Switch | What it does |
| --- | --- |
| `FERRYMAN_UPDATE_FEED_URL` | Build time: the feed the app reads. |
| `FERRYMAN_TEST_USER_DATA` | The app's data folder. Electron ignores `HOME` for it, so without this a test copy writes your real `~/Library/Application Support/Ferryman Code`. |
| `FERRYMAN_NO_MOVE=1` | No "Move to Applications" question. Without it, a copy outside Applications can replace your installed app. |
| `FERRYMAN_TEST_MOCK_KEYCHAIN=1` | Chromium's mock keychain, for a throwaway `HOME` with no login keychain. |

The log (`updates:` lines) shows each step, including `install requested by the window` when **Update now** is clicked.

## Stable signing without a Developer ID

A `--public` Mac build can be signed with a self-signed code-signing certificate instead of a Developer ID.

**What it fixes:** an ad-hoc build's code identity changes with every build, so macOS forgets permissions it granted to Ferryman (Files and Folders, Accessibility, Screen Recording) after each update. A self-signed build keeps the same certificate in every release, so its identity stays the same and those permissions survive updates.

**What it does not fix:** the keychain prompt. macOS keys a keychain item's access by Team ID, and only an Apple Developer ID has one, so the "Ferryman Safe Storage" item still asks once after each update (Always Allow), self-signed or ad-hoc. Tested on a real login keychain on 2026-12-23: the prompt appeared again after an update signed with the same certificate. A Developer ID is the fix. It does not make a download open without a prompt: the build is not notarized, so Gatekeeper still needs right-click → Open (or the `xattr` line below) on a downloaded copy, as with an ad-hoc build.

**One-time setup** (on the Mac that builds releases):

1. Keychain Access → Certificate Assistant → Create a Certificate…
2. Name: `Ferryman Code Self-Signed`. Identity Type: Self Signed Root. Certificate Type: Code Signing. Create.
3. In the login keychain, open the certificate's Get Info → Trust → Code Signing: Always Trust.

**Build:**

```
cd apps/desktop
FERRYMAN_MAC_SIGN_IDENTITY="Ferryman Code Self-Signed" FERRYMAN_APP_VERSION=<version> node scripts/package.mjs --public
```

`release.mjs --dry-run` then prints `signing: self-signed: Ferryman Code Self-Signed` for the app. An ad-hoc build prints a warning instead; it is still published.

**What the build checks:** before it builds, the certificate must be listed as a valid code-signing identity (`security find-identity -v -p codesigning`), or it stops. electron-builder signs with that identity and fails rather than skipping. Afterwards the app's designated requirement must name `in.impiclabs.ferrymancode` and a `certificate leaf`, must not name a cdhash, and `codesign -dv` must show `Authority=Ferryman Code Self-Signed`. Any failure stops the build. This path never notarizes, and it does not combine with `--release`, `CSC_LINK` or `CSC_NAME`.

**Backup:** in Keychain Access, select the certificate (with its private key), then File → Export Items… as a `.p12` with a strong password. Keep the file and the password somewhere off this Mac (a password manager, not the repo). To use it on another Mac, double-click the `.p12`, then set the trust again.

**If it is lost:** a new certificate with the same name has a different hash, so the next release has a new identity. macOS treats the next release as a new app for permissions granted by identity, so people may need to grant those again once. Nothing else breaks.

## Known issues and limits

- **Keychain prompt after an update:** without an Apple Developer ID, macOS asks once after each update to let Ferryman use its "Ferryman Safe Storage" keychain item (Always Allow). The self-signed certificate does not stop this (tested); only a Developer ID's Team ID does. Accepted for now; buy the Developer ID to remove it.
- **First open:** an unsigned app needs right-click → Open the first time it is installed by hand.
- **undici and large downloads:** `fetch` stalled at 75% of a 225 MB zip with `assert(!this.paused)` when the server closed the connection. The download uses Node's http/https client for this reason; `macUpdate.test.ts` covers a large download over a closing connection.

## Rollback

- Stop a bad version being offered: put the previous `latest-mac.yml` back (the publish script keeps it as `latest-mac.yml.prev`).
- People who already installed it stay on it until a newer version ships. Ship the fix as a higher version; the app never installs an older one.
- Each person's previous app is in their Trash.

## Windows

Built on a Windows PC: `FERRYMAN_APP_VERSION=<version> node scripts/package.mjs` there makes `Ferryman-Code-Setup-<version>-x64.exe`, its `.blockmap` and `latest.yml`, which go to `updates/code/win/` (`release.mjs --platform win`). Unsigned builds update, with a SmartScreen warning on first install.
