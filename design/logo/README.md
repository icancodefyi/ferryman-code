# Ferryman Code logo

- `ferryman-logo-1024.png`: the master, The Portal (the 1024px macOS icon with its plate).
- `ferryman-logo-sizes.png`: the master at 256, 128, 64, 32 and 16px.
- `make-icon.py`: the script that paints the master and writes the app's icon files. Run it from `apps/desktop`:
  `pnpm --filter @ferryman/desktop icon` (it writes `apps/desktop/resources/icon.{png,icns,ico}` and the web icons).

The icon files the app uses are in `apps/desktop/resources/` and `apps/web/public/`; they are generated from the master, so
change `make-icon.py` rather than the PNGs.
