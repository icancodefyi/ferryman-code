"""Builds the app icon from the master: resources/icon.{png,icns,ico} and the web app's icons (apps/web/public).

The master is ferryman-logo-1024.png, the paper icon: a 1024 square already on the macOS plate (rounded corners,
transparent outside). Every output is resized from it, so rerunning this script gives the same files.

Needs python3 with Pillow, and macOS iconutil for the .icns.
"""
import os, subprocess, tempfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "..", "apps", "desktop", "resources")
WEB = os.path.join(HERE, "..", "..", "apps", "web", "public")
MASTER = os.path.join(HERE, "ferryman-logo-1024.png")


def main():
    big = Image.open(MASTER).convert("RGBA")
    assert big.size == (1024, 1024), "the master must be 1024 x 1024"

    # The app icon, with its plate.
    big.save(os.path.join(RES, "icon.png"))

    # macOS: an iconset from the master, then iconutil.
    with tempfile.TemporaryDirectory() as tmp:
        iconset = os.path.join(tmp, "icon.iconset")
        os.mkdir(iconset)
        for px in (16, 32, 64, 128, 256, 512, 1024):
            img = big.resize((px, px), Image.LANCZOS)
            if px <= 512:
                img.save(os.path.join(iconset, f"icon_{px}x{px}.png"))
            if px >= 32:
                img.save(os.path.join(iconset, f"icon_{px // 2}x{px // 2}@2x.png"))
        subprocess.run(["iconutil", "-c", "icns", iconset, "-o", os.path.join(RES, "icon.icns")], check=True)

    # Windows draws icons edge to edge: the plate cropped to its shape.
    crop = big.crop((100, 100, 924, 924))
    ico = [crop.resize((s, s), Image.LANCZOS) for s in (16, 24, 32, 48, 256)]
    ico[-1].save(os.path.join(RES, "icon.ico"), sizes=[(i.width, i.height) for i in ico], append_images=ico[:-1])

    # The web app's icons, from the master.
    big.resize((180, 180), Image.LANCZOS).save(os.path.join(WEB, "apple-touch-icon.png"))
    big.resize((192, 192), Image.LANCZOS).save(os.path.join(WEB, "icon-192.png"))
    big.resize((512, 512), Image.LANCZOS).save(os.path.join(WEB, "icon-512.png"))
    print("wrote resources/icon.png, icon.icns, icon.ico and the web icons")


if __name__ == "__main__":
    main()
