"""Builds the app icon: resources/icon.{png,icns,ico} and the web app's icons (apps/web/public).

The art is "The Portal": a polished graphite arch around a dark glass portal. Its prompt, `>_`, is the light, the
green of the app's accent (#4ade80). The arch is a lancet, with a bevel from a smoothed height field and a metal
lit from above. It is rendered at 2x and reduced, so the edges are clean. Rerunning this script gives the same picture.

The macOS plate follows Apple's grid: a 1024 canvas, an 824 square with ~185 radius corners inset 100, and a soft
shadow (26px blur, 14px down). The web icons are full bleed, since browsers and iOS round them themselves.

Needs python3 with numpy, scipy and Pillow, and macOS iconutil for the .icns.
"""
import os, subprocess, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "resources")
WEB = os.path.join(HERE, "..", "..", "web", "public")
S = 2  # render at 2x, reduce at the end
N = 1024 * S


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def paint():
    """The scene, full bleed (1024 x 1024 RGB, as floats 0 to 1)."""
    Y, X = (np.mgrid[0:N, 0:N].astype(np.float32) + 0.5) / S

    def blur(a, sig):
        return gaussian_filter(a, sig * S)

    def norm3(x, y, z):
        l = np.sqrt(x * x + y * y + z * z) + 1e-9
        return x / l, y / l, z / l

    # geometry: lancet arch, frame and portal
    x0,hw,k,ys,yb=512.,184.,1.62,486.,792.
    R=k*hw; c=R-hw
    def arch_sd(off):
        d1=np.hypot(X-(x0-c),Y-ys); d2=np.hypot(X-(x0+c),Y-ys)
        up=np.maximum(d1,d2)-(R-off); side=np.abs(X-x0)-(hw-off)
        return np.maximum(np.where(Y<ys,up,side),Y-(yb-off))
    T=62.
    outer=arch_sd(0); inner=arch_sd(T)
    frame_m=((outer<0)&(inner>0)).astype(np.float32)
    portal_m=(inner<=0).astype(np.float32)
    frame_soft=blur(frame_m,1.2)
    portal_soft=blur(portal_m,1.5)

    # plate: neutral graphite, lit from above, a faint pool under the threshold
    img=np.zeros((N,N,3),np.float32)
    ty=np.clip((Y-100)/824,0,1)
    img+=(np.array([0x25,0x27,0x2b])/255)*(1-ty)[...,None]+(np.array([0x0c,0x0d,0x0f])/255)*ty[...,None]
    img+=np.array([0.02,0.07,0.04])*np.exp(-((X-x0)/230)**2-((Y-(yb+34))/30)**2)[...,None]
    # the frame's soft shadow on the plate
    sh=blur(np.roll(frame_m,int(24*S),0),18)
    img*=(1-0.5*sh)[...,None]

    # frame: a smooth height field from the blurred mask gives a clean, even bevel
    h=blur(frame_m,7)*1.0+0.0*frame_m
    gy,gx=np.gradient(h); gx=gx*S*4.2; gy=gy*S*4.2
    nx,ny,nz=norm3(-gx,-gy,np.ones_like(gx))
    L=norm3(np.float32(-0.35),np.float32(-0.8),np.float32(0.5))
    Hh=norm3(L[0],L[1],L[2]+1.0)
    diff=np.clip(nx*L[0]+ny*L[1]+nz*L[2],0,1)
    spec=np.clip(nx*Hh[0]+ny*Hh[1]+nz*Hh[2],0,1)
    base=np.array([0x2a,0x2d,0x32])/255
    F=base*(0.22+0.98*diff)[...,None]
    # polished edge: a narrow highlight on the outer edge that faces up-left, a shade on the lower-right
    edge_out=np.clip(1-blur(frame_m,2.2)*0+0,0,1)
    rimw=np.exp(-((-outer)/3.0)**2)*np.clip(-(nx*L[0]+ny*L[1])*0.9+0.2,0,1)
    F+=np.array([0.85,0.9,0.92])*(rimw*0.42)[...,None]
    F*=(1-0.25*np.exp(-((inner-0)/2.0)**2)*0)[...,None]
    F+=np.array([0.92,0.94,0.96])*(spec**36*0.55+spec**8*0.05)[...,None]
    # light coming off the portal onto the inner edge: soft, not a line
    pg=blur(portal_m,7)
    F+=np.array([0.20,0.95,0.55])*(0.22*pg*(1-nz))[...,None]
    # gentle ambient occlusion where the frame meets the plate
    ao=blur(frame_m,20)
    F*=(0.82+0.18*ao)[...,None]
    img=img*(1-frame_soft)[...,None]+F*frame_soft[...,None]

    # portal: dark glass with depth and a faint rise of light from the threshold
    py=np.clip((Y-(ys-60))/(yb-(ys-60)),0,1)
    top=np.array([0x03,0x0b,0x08])/255; low=np.array([0x0b,0x3a,0x23])/255
    P=top*(1-py**1.5)[...,None]+low*(py**1.5)[...,None]
    P+=np.array([0.10,0.55,0.32])*(0.10*np.exp(-((Y-yb)/70)**2)*np.exp(-((X-x0)/170)**2))[...,None]
    sheen=np.exp(-((((X-x0)*0.6+(Y-ys)*0.8)+30)/44)**2)*(Y<ys+140)
    P+=np.array([0.55,0.8,0.68])*(0.035*sheen)[...,None]
    # inner edge falls off into the frame: a soft inset shadow, not a line
    edge=sstep(0,34,-inner)
    P*=(0.55+0.45*edge)[...,None]
    img=img*(1-portal_soft)[...,None]+P*portal_soft[...,None]

    # the prompt: a crisp core with a soft halo
    def seg(ax,ay,bx,by,w):
        ux,uy=bx-ax,by-ay; L2=ux*ux+uy*uy
        tt=np.clip(((X-ax)*ux+(Y-ay)*uy)/L2,0,1)
        return np.hypot(X-ax-ux*tt,Y-ay-uy*tt)-w
    cx,cy=x0-40,604.
    chev=np.minimum(seg(cx-30,cy-44,cx+22,cy,11),seg(cx+22,cy,cx-30,cy+44,11))
    cur=np.maximum(np.abs(X-(x0+42))-22,np.abs(Y-(cy+32))-11)
    glyph=np.minimum(chev,cur)
    core=1-sstep(-1.1,0.9,glyph)
    halo=np.exp(-np.clip(glyph,0,None)/9)
    GREEN=np.array([0.29,0.87,0.50]); MINT=np.array([0.80,1.0,0.90])
    img+=GREEN*(0.16*halo*portal_soft)[...,None]
    img=img*(1-core)[...,None]+(GREEN*0.97+MINT*0.1)[None,None,:]*core[...,None]*portal_soft[...,None]+img*0

    # light bloom: only from the prompt's core and the portal's threshold
    emit=np.clip(core*portal_soft,0,1)[...,None]*GREEN[None,None,:]
    for sg,w in ((3,0.5),(12,0.35),(30,0.22)):
        img+=np.stack([blur(emit[...,i],sg) for i in range(3)],-1)*w

    return np.clip(img, 0, 1)


def plate(scene):
    """The scene on the macOS plate, with its shadow, as a 1024 RGBA image."""
    im = Image.fromarray((scene * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
    mask = Image.new("L", (4096, 4096), 0)
    ImageDraw.Draw(mask).rounded_rectangle([400, 400, 3696, 3696], 740, fill=255)
    mask = mask.resize((1024, 1024), Image.LANCZOS)
    out = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([100, 114, 924, 938], 185, fill=(0, 0, 0, 120))
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(26)))
    out.paste(im.convert("RGBA"), (0, 0), mask)
    hl = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    ImageDraw.Draw(hl).rounded_rectangle([101, 101, 923, 923], 184, outline=(255, 255, 255, 18), width=2)
    out.alpha_composite(hl)
    return out


def main():
    scene = paint()
    full = Image.fromarray((scene * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
    big = plate(scene)
    big.save(os.path.join(RES, "icon.png"))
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
    # The web app's icons, full bleed.
    full.resize((180, 180), Image.LANCZOS).save(os.path.join(WEB, "apple-touch-icon.png"))
    full.resize((192, 192), Image.LANCZOS).save(os.path.join(WEB, "icon-192.png"))
    full.resize((512, 512), Image.LANCZOS).save(os.path.join(WEB, "icon-512.png"))
    print("wrote resources/icon.png, icon.icns, icon.ico and the web icons")


if __name__ == "__main__":
    main()
