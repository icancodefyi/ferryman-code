"""Builds resources/icon.{svg,png,icns,ico} for Ferryman: two hand-off arrows, white and grey, on the dark macOS plate
(1024 canvas, 824 square inset 100 with ~185 radius corners, #1f1f21 to #121213 gradient, soft shadow).
Needs python3 with Pillow, and macOS iconutil for the .icns. Replaces Ferryman's flame (make-icon.py)."""
import os, shutil, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "resources")
S = 4  # supersampling

def arrow(d, y, x0, x1, head, color, width):
    d.line([(x0, y), (x1, y)], fill=color, width=width)
    sign = 1 if x1 > x0 else -1
    tip = (x1, y)
    d.line([tip, (x1 - sign * head, y - head)], fill=color, width=width)
    d.line([tip, (x1 - sign * head, y + head)], fill=color, width=width)
    for p in (tip, (x1 - sign * head, y - head), (x1 - sign * head, y + head), (x0, y)):
        r = width // 2
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=color)

def plate(size=1024):
    n = size * S
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    inset, side, radius = 100 * S, 824 * S, 185 * S
    shadow = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([inset, inset + 12 * S, inset + side, inset + side + 12 * S], radius, fill=(0, 0, 0, 128))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(28 * S)))
    grad = Image.new("RGBA", (n, n))
    gd = ImageDraw.Draw(grad)
    top, bot = (0x1F, 0x1F, 0x21), (0x12, 0x12, 0x13)
    for yy in range(inset, inset + side):
        t = (yy - inset) / side
        gd.line([(0, yy), (n, yy)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bot)) + (255,))
    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle([inset, inset, inset + side, inset + side], radius, fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    w, head = 56 * S, 92 * S
    arrow(d, 400 * S, 300 * S, 724 * S, head, (247, 247, 248, 255), w)
    arrow(d, 624 * S, 724 * S, 300 * S, head, (138, 138, 140, 255), w)
    return img.resize((size, size), Image.LANCZOS)

def main():
    big = plate(1024)
    big.resize((512, 512), Image.LANCZOS).save(os.path.join(RES, "icon.png"))
    tmp = tempfile.mkdtemp()
    iconset = os.path.join(tmp, "icon.iconset")
    os.makedirs(iconset)
    for px in (16, 32, 128, 256, 512):
        big.resize((px, px), Image.LANCZOS).save(os.path.join(iconset, f"icon_{px}x{px}.png"))
        big.resize((px * 2, px * 2), Image.LANCZOS).save(os.path.join(iconset, f"icon_{px}x{px}@2x.png"))
    subprocess.run(["iconutil", "-c", "icns", iconset, "-o", os.path.join(RES, "icon.icns")], check=True)
    shutil.rmtree(tmp)
    crop = big.crop((100, 88, 924, 936)).resize((256, 256), Image.LANCZOS)
    crop.save(os.path.join(RES, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (256, 256)])
    with open(os.path.join(RES, "icon.svg"), "w") as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">'
                '<stop offset="0" stop-color="#1f1f21"/><stop offset="1" stop-color="#121213"/></linearGradient></defs>'
                '<rect x="100" y="100" width="824" height="824" rx="185" fill="url(#g)"/>'
                '<g fill="none" stroke-width="56" stroke-linecap="round" stroke-linejoin="round">'
                '<path d="M300 400H724M724 400L632 308M724 400L632 492" stroke="#f7f7f8"/>'
                '<path d="M724 624H300M300 624L392 532M300 624L392 716" stroke="#8a8a8c"/></g></svg>\n')
    print("wrote icon.png, icon.icns, icon.ico, icon.svg")

if __name__ == "__main__":
    main()
