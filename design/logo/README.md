# Ferryman Code logo

- `ferryman-logo-1024.png`: the master, the paper icon: a 1024px macOS icon already on its plate (rounded corners, transparent outside).
- `ferryman-logo.svg`: the paper icon as vector art.
- `ferryman-logo-sizes.png`: the master at 16, 24, 32, 48, 64, 128, 256 and 512px.
- `make-icon.py`: writes the app's icon files from the master. Run it from this folder:
  `python3 make-icon.py` (needs Pillow, and macOS `iconutil` for the `.icns`).

It writes `apps/desktop/resources/icon.{png,icns,ico}` and the web app's `apple-touch-icon.png`, `icon-192.png` and `icon-512.png`.
Those files are generated, so change the master and rerun the script rather than editing them by hand.
