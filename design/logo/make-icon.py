"""Builds the app icon from the master: resources/icon.{png,icns,ico} and the web app's icons (apps/web/public).

The master is ferryman-logo-1024.png, the paper icon: its rounded square fills the whole 1024 canvas. The Mac icon
puts it on Apple's icon grid (an 824 square centred on 1024, with the soft shadow every macOS icon has), so it sits at
the same size as the other apps in the Dock. Windows and the web draw icons edge to edge, so they take the square
whole. Every output is made from the master, so rerunning this script gives the same files.

Needs python3 with Pillow, and macOS iconutil for the .icns.
"""
import os, subprocess, tempfile
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "..", "apps", "desktop", "resources")
WEB = os.path.join(HERE, "..", "..", "apps", "web", "public")
MASTER = os.path.join(HERE, "ferryman-logo-1024.png")

# Apple's macOS icon grid on a 1024 canvas: the rounded square is 824 across, 100 in from each edge.
GRID = 824
INSET = (1024 - GRID) // 2


def on_mac_grid(square):
    """The square at Apple's grid size, centred on a clear 1024 canvas, over a soft drop shadow."""
    plate = square.resize((GRID, GRID), Image.LANCZOS)
    alpha = plate.getchannel("A")
    shadow = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    ink = Image.new("RGBA", (GRID, GRID), (0, 0, 0, 76))
    shadow.paste(ink, (INSET, INSET + 10), alpha)
    shadow = shadow.filter(ImageFilter.GaussianBlur(14))
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    canvas.alpha_composite(shadow)
    canvas.alpha_composite(plate, (INSET, INSET))
    return canvas


def main():
    square = Image.open(MASTER).convert("RGBA")
    assert square.size == (1024, 1024), "the master must be 1024 x 1024"
    big = on_mac_grid(square)

    # The Mac app icon, on Apple's grid (the Dock in a dev build reads this one).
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

    # Windows draws icons edge to edge: the square whole.
    ico = [square.resize((s, s), Image.LANCZOS) for s in (16, 24, 32, 48, 256)]
    ico[-1].save(os.path.join(RES, "icon.ico"), sizes=[(i.width, i.height) for i in ico], append_images=ico[:-1])

    # The web app's icons, edge to edge: the favicon, and the mark the app draws in the notch and its empty states.
    square.resize((180, 180), Image.LANCZOS).save(os.path.join(WEB, "apple-touch-icon.png"))
    square.resize((192, 192), Image.LANCZOS).save(os.path.join(WEB, "icon-192.png"))
    square.resize((512, 512), Image.LANCZOS).save(os.path.join(WEB, "icon-512.png"))
    print("wrote resources/icon.png, icon.icns, icon.ico and the web icons")


if __name__ == "__main__":
    main()
