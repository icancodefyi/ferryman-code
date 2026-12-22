# Ferryman Code logo

- `ferryman-logo-1024.png`: the master, the paper icon: its rounded square fills the whole 1024px canvas. The Mac app
  icon is made from it on Apple's icon grid (824px square, centred, with a soft shadow) so it matches other apps in the
  Dock; Windows and the web use the square edge to edge.
- `ferryman-logo.svg`: the paper icon as vector art.
- `github-app-logo-512.png`: the logo for the Ferryman Code GitHub App (the `ferryman-code[bot]` co-author), the paper icon
  on navy `#0B1226`; use that colour as the App's badge background.
- `ferryman-logo-sizes.png`: the master at 16, 24, 32, 48, 64, 128, 256 and 512px.
- `make-icon.py`: writes the app's icon files from the master. Run it from this folder:
  `python3 make-icon.py` (needs Pillow, and macOS `iconutil` for the `.icns`).

It writes `apps/desktop/resources/icon.{png,icns,ico}` and the web app's `apple-touch-icon.png`, `icon-192.png` and `icon-512.png`.
Those files are generated, so change the master and rerun the script rather than editing them by hand.
