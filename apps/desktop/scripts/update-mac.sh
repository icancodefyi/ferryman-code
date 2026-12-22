#!/bin/bash
# Updates Ferryman Code on a Mac from the public feed, without a paid Apple Developer ID.
#
#   curl -fsSL https://tryferryman.com/updates/code/mac/update.sh -o update.sh && bash update.sh
#
# What it does, in order:
#   1. reads latest-mac.yml from the feed (the version, the zip's name and its SHA-512);
#   2. compares that version with the installed app and stops if it is not newer;
#   3. downloads the zip over HTTPS and checks its SHA-512 against the feed, or stops;
#   4. unpacks it with ditto (which keeps the app's files intact), quits Ferryman, and moves the old app to the Trash;
#   5. moves the new app into /Applications and clears the download quarantine flag, which macOS sets on anything
#      downloaded (the app is not signed by an Apple Developer ID, so Gatekeeper would otherwise refuse it);
#   6. opens the app.
# Your chats and settings live in ~/.ferryman-code and ~/Library/Application Support, and are never touched.
#
# Test overrides: FERRYMAN_UPDATE_BASE (feed folder), FERRYMAN_APP_DIR (where Ferryman Code.app lives),
# FERRYMAN_NO_LAUNCH=1 (do not open the app at the end).

set -euo pipefail

BASE="${FERRYMAN_UPDATE_BASE:-https://tryferryman.com/updates/code/mac}"
APP_DIR="${FERRYMAN_APP_DIR:-/Applications}"
APP="$APP_DIR/Ferryman Code.app"
NAME="Ferryman Code"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/ferryman-update.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

say() { printf '%s\n' "$*"; }
die() { printf 'update: %s\n' "$*" >&2; exit 1; }

command -v ditto >/dev/null || die "ditto is missing; this script needs macOS"

# 1. The feed. Its top-level lines (no indent) are the newest version, its file and its hash.
say "Checking $BASE/latest-mac.yml"
curl -fsSL --max-time 60 "$BASE/latest-mac.yml" -o "$WORK/latest-mac.yml" || die "could not read the update feed"
latest="$(sed -n 's/^version: *//p' "$WORK/latest-mac.yml" | head -n 1 | tr -d '"' | tr -d "'")"
zip_name="$(sed -n 's/^path: *//p' "$WORK/latest-mac.yml" | head -n 1 | tr -d '"' | tr -d "'")"
want_sha="$(sed -n 's/^sha512: *//p' "$WORK/latest-mac.yml" | head -n 1 | tr -d '"' | tr -d "'")"
[ -n "$latest" ] && [ -n "$zip_name" ] && [ -n "$want_sha" ] || die "the feed is missing its version, file or hash"
case "$zip_name" in */*|*..*) die "the feed names an unexpected file: $zip_name" ;; esac

# 2. The installed version, from the app's own Info.plist. A missing app counts as version 0.
installed="0"
if [ -f "$APP/Contents/Info.plist" ]; then
  installed="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist" 2>/dev/null || echo 0)"
fi
say "Installed: $installed   Latest: $latest"
if [ "$installed" = "$latest" ] || [ "$(printf '%s\n%s\n' "$installed" "$latest" | sort -V | tail -n 1)" != "$latest" ]; then
  say "Ferryman Code is up to date."
  exit 0
fi

# 3. The download, checked against the feed's hash before anything is installed.
say "Downloading $zip_name"
curl -fL --max-time 900 "$BASE/$zip_name" -o "$WORK/$zip_name" || die "download failed"
got_sha="$(openssl dgst -sha512 -binary "$WORK/$zip_name" | openssl base64 -A)"
[ "$got_sha" = "$want_sha" ] || die "the download does not match the feed's hash; nothing was installed"

# 4. Unpack, quit the running app, and move the old copy to the Trash (not deleted).
mkdir "$WORK/stage"
ditto -x -k "$WORK/$zip_name" "$WORK/stage"
[ -d "$WORK/stage/$NAME.app" ] || die "the download does not contain $NAME.app"

if pgrep -x "$NAME" >/dev/null 2>&1 || pgrep -f "$NAME.app/Contents/MacOS" >/dev/null 2>&1; then
  say "Quitting $NAME"
  osascript -e "tell application \"$NAME\" to quit" >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do
    pgrep -f "$NAME.app/Contents/MacOS" >/dev/null 2>&1 || break
    sleep 1
  done
  pgrep -f "$NAME.app/Contents/MacOS" >/dev/null 2>&1 && die "$NAME is still running; quit it and run this again"
fi

if [ -e "$APP" ]; then
  trash="$HOME/.Trash/$NAME $installed.app"
  [ -e "$trash" ] && trash="$HOME/.Trash/$NAME $installed $(date +%H%M%S).app"
  mv "$APP" "$trash"
  say "Old version moved to the Trash: $trash"
fi

# 5. Install the new app and clear the quarantine flag macOS set on the download.
mv "$WORK/stage/$NAME.app" "$APP"
xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true
say "Installed $NAME $latest in $APP_DIR"

# 6. Open it.
if [ "${FERRYMAN_NO_LAUNCH:-0}" != "1" ]; then
  open "$APP"
fi
