"""Builds the app icon: resources/icon.{png,icns,ico} and the web app's icons (apps/web/public).

The art is "The Doorway": a pointed stone arch in a cave wall, open on bright green light (the app's accent,
#4ade80), with steps down to still water that carries its reflection. It is painted, not drawn: every pixel is
lit from the doorway (stone and rock as height fields, light falloff, bloom, mist, ripples, grain), so rerunning
this script gives the same picture.

The plate follows Apple's macOS grid: a 1024 canvas, an 824 square with ~185 radius corners inset 100, and a
soft shadow (28px blur, 12px down). At 16 and 32 px the scene is cropped close round the doorway, so the
smallest sizes still show the arch rather than a smudge. The web icons are full bleed (browsers and iOS round
them themselves).

Needs python3 with numpy, scipy and Pillow, and macOS iconutil for the .icns.
"""
import os, shutil, subprocess, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter, map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, "..", "resources")
WEB = os.path.join(HERE, "..", "..", "web", "public")
N = 1024
Y, X = np.mgrid[0:N, 0:N].astype(np.float32)


def paint():
    """The scene, full bleed, as an N x N RGB image."""
    rng=np.random.default_rng(11)

    def noise(base, seed, sx=1.0, sy=1.0):
        r=np.random.default_rng(seed)
        g=r.random((max(2,int(base*sy)),max(2,int(base*sx)))).astype(np.float32)
        return np.asarray(Image.fromarray(g).resize((N,N),Image.BICUBIC),dtype=np.float32)
    def fbm(base, seed, oct=6, sx=1.0, sy=1.0, gain=.5):
        t=np.zeros((N,N),np.float32); a=1; s=0
        for i in range(oct):
            t+=a*noise(base*2**i, seed+i, sx, sy); s+=a; a*=gain
        t/=s; return (t-t.min())/(t.max()-t.min())

    GREEN=np.array([74,222,128],np.float32)/255
    HOT=np.array([226,255,236],np.float32)/255
    DEEP=np.array([20,120,70],np.float32)/255

    # ---- the doorway: a lancet arch. x0 centre, hw half width, ys springing line, yf floor
    x0, hw, ys, yf = 512., 96., 452., 712.
    def arch_sd(hw, R, ys, yf):
        c=R-hw
        d1=np.hypot(X-(x0-c),Y-ys); d2=np.hypot(X-(x0+c),Y-ys)
        upper=np.maximum(d1,d2)-R
        side=np.abs(X-x0)-hw
        sd=np.where(Y<ys,upper,side)
        return np.maximum(sd, Y-yf)
    R=hw*2.5
    sd_open=arch_sd(hw,R,ys,yf)                    # <0 inside the light
    FW=54
    sd_frame=arch_sd(hw+FW,R+FW,ys,yf+30)          # <0 inside the stone surround
    apex=ys-np.sqrt(R**2-(R-hw)**2)

    # ---- rock: a height field lit by the doorway
    h=0.62*fbm(3,1,6,gain=.45)+0.28*fbm(9,40,5,sx=.7,sy=1.5)+0.06*fbm(48,80,3)
    forms=fbm(2,120,3)
    # strata: faint diagonal layering in the rock
    h+=0.06*np.sin((X*0.35+Y)*0.045+6*fbm(3,90,3))
    gy,gx=np.gradient(gaussian_filter(h,1.2))
    def lit(height_grad_x, height_grad_y, strength, lx, ly, lz=140.):
        nx=-height_grad_x*strength; ny=-height_grad_y*strength; nz=np.ones_like(nx)
        l=np.sqrt(nx**2+ny**2+nz**2); nx/=l; ny/=l; nz/=l
        dx=lx-X; dy=ly-Y; dz=np.full_like(dx,lz); dl=np.sqrt(dx**2+dy**2+dz**2)
        lam=np.clip((nx*dx+ny*dy+nz*dz)/dl,0,1)
        return lam, dl
    lx, ly = x0, (apex+yf)/2+40
    lam,dl=lit(gx,gy,520,lx,ly)
    fall=1/(1+(dl/190)**2.6)
    rock=np.zeros((N,N,3),np.float32)
    ambient=np.array([0.030,0.034,0.048])
    rock+=ambient*(0.6+0.8*h)[...,None]
    ROCKLIT=GREEN*0.55+np.array([0.30,0.36,0.34])*0.45
    rock+=(ROCKLIT*1.05)[None,None,:]*(lam**1.6*fall)[...,None]*(0.5+0.7*h)[...,None]
    # deep crevices stay black
    cav=np.clip((h-0.22)/0.55,0,1)**1.2*np.clip(0.35+forms,0,1)
    rock*=cav[...,None]*0.9+0.1

    # ---- the stone surround: voussoirs and jambs, each block its own height and wear
    inside_frame=(sd_frame<0)&(sd_open>=0)
    c=R-hw
    ang_l=np.arctan2(Y-ys, X-(x0-c)); ang_r=np.arctan2(Y-ys, X-(x0+c))
    upper=Y<ys
    # block index along the surround
    t_side=(yf+30-Y)/46.0
    t_arch_r=( (ang_l+np.pi) )/0.105   # right half uses the left centre
    t_arch_l=( (ang_r+np.pi) )/0.105
    t=np.where(upper, np.where(X>x0, t_arch_r, t_arch_l+37), t_side)
    blk=np.floor(t); fr=t-blk
    mortar=np.clip(1-np.minimum(fr,1-fr)/0.06,0,1)
    # a course split across the width on the jambs only
    depth=-sd_open  # negative inside frame; use distance from opening
    course=np.where(upper,0,(np.floor((-sd_open)/ (FW/2)+100)%2))
    bh=(np.sin(blk*12.9898+course*78.233)*43758.5453)%1
    stone_h=0.6+0.22*bh+0.10*fbm(24,200,4)+0.04*fbm(140,260,2)
    # bevel: stones round off toward their edges and toward the opening
    bevel=np.clip(np.minimum(np.minimum(fr,1-fr)/0.18,1),0,1)
    edge_open=np.clip(sd_open/10,0,1); edge_out=np.clip(-sd_frame/10,0,1)
    stone_h=stone_h*bevel*edge_open*edge_out-0.4*mortar
    sgy,sgx=np.gradient(gaussian_filter(stone_h,1.0))
    slam,sdl=lit(sgx,sgy,180,lx,ly,lz=70.)
    sfall=1/(1+(sdl/170)**2)
    stone=np.array([0.05,0.055,0.06])*(0.5+stone_h[...,None])
    stone=stone+(ROCKLIT*1.35)[None,None,:]*(slam*sfall)[...,None]*(0.6+0.5*stone_h)[...,None]
    # a hot rim on the inner reveal, where the light grazes the stone
    rim=np.exp(-np.clip(sd_open,0,None)/7)*(sd_open>=0)
    stone+= (HOT*0.9)[None,None,:]*rim[...,None]
    stone*= (1-0.75*mortar)[...,None]
    img=rock.copy()
    m=inside_frame[...,None]
    img=np.where(m,stone,img)
    # a soft contact shadow just outside the surround
    sh=np.clip(1-np.abs(sd_frame)/18,0,1)*(sd_frame>0)
    img*= (1-0.55*sh)[...,None]

    # ---- the light beyond: not flat, a bright core low down and haze rising
    inside=sd_open<0
    ty=np.clip((Y-apex)/(yf-apex),0,1)
    core=np.exp(-((X-x0)/70)**2-((Y-(yf-40))/150)**2)
    haze=0.55+0.45*fbm(10,300,4,sx=.4,sy=1.8)
    L=(GREEN*(0.75+0.25*ty)[...,None]*haze[...,None]) + HOT*(core*1.1)[...,None]
    # a far shore glimpsed through the door: a faint darker band near the floor
    shore=np.exp(-((Y-(yf-70))/16)**2)*0.18*(0.6+0.4*fbm(20,330,3,sx=2))
    L*= (1-shore)[...,None]
    img=np.where(inside[...,None],L,img)

    # ---- steps down to the water
    for i,(top,hwid) in enumerate([(yf,168),(yf+30,212),(yf+60,258)]):
        ystep=top; hgt=30
        face=(Y>=ystep+9)&(Y<ystep+hgt)&(np.abs(X-x0)<hwid)
        topf=(Y>=ystep)&(Y<ystep+9)&(np.abs(X-x0)<hwid)
        tex=0.6+0.4*fbm(50,400+i,3,sx=3)
        near=np.exp(-((X-x0)/(130+40*i))**2)
        img=np.where(topf[...,None], (GREEN*0.95*near*tex+HOT*0.35*near**3)[...,None].transpose(0,1,2) if False else ((GREEN*0.95)[None,None,:]*(near*tex)[...,None]+(HOT*0.35)[None,None,:]*(near**3)[...,None]), img)
        edge=np.exp(-((Y-(ystep+9))/1.6)**2)*near
        img=np.where(face[...,None], (np.array([0.008,0.010,0.012])[None,None,:]*tex[...,None]+(GREEN*0.04)[None,None,:]*near[...,None]*tex[...,None]), img)
    WL=yf+90   # waterline

    # ---- light shafts spilling out of the doorway
    ang=np.arctan2(Y-(yf-60),X-x0)
    streak=fbm(1,500,1)  # placeholder shape
    ray=np.interp(ang,np.linspace(-np.pi,np.pi,720),np.random.default_rng(5).random(720).repeat(1)).astype(np.float32)
    ray=gaussian_filter(ray,2)
    rd=np.hypot(X-x0,Y-(yf-60))
    shaft=(ray**3)*np.exp(-rd/260)*(sd_open>0)*(Y<WL)*0.22
    img+= (GREEN*shaft[...,None])

    # ---- water: the scene above, mirrored and broken by ripples
    water=Y>=WL
    rip=fbm(6,600,5,sx=.25,sy=3.0)
    dispx=(rip-0.5)*90*np.clip((Y-WL)/260,0.15,1)
    srcy=np.clip(2*WL-Y-6,0,N-1); srcx=np.clip(X+dispx,0,N-1)
    refl=np.stack([gaussian_filter(map_coordinates(img[...,k],[srcy,srcx],order=1),(4,1.5)) for k in range(3)],-1)
    refl*=np.clip((Y-WL)/40,0.25,1)[...,None]
    dark=np.exp(-(Y-WL)/240)[...,None]
    band=(0.45+0.75*fbm(14,650,4,sx=.12,sy=5.0))[...,None]
    wat=refl*0.95*dark*band + np.array([0.008,0.012,0.016])
    # glints where the ripples face the light
    glint=np.clip((fbm(30,700,3,sx=.2,sy=4)-0.72)*6,0,1)*np.exp(-((X-x0)/150)**2)*np.exp(-(Y-WL)/180)
    wat+= (HOT*0.8)[None,None,:]*glint[...,None]
    img=np.where(water[...,None],wat,img)
    # a bright seam where the bottom step meets the water
    seam=np.exp(-((Y-WL)/2.5)**2)*np.exp(-((X-x0)/240)**2)
    img+= (GREEN*0.7)[None,None,:]*seam[...,None]

    # ---- mist lying on the water
    mist=fbm(5,800,5,sx=.35,sy=1.2)
    mband=np.exp(-((Y-(WL+6))/46)**2)
    img+= (np.array([0.18,0.42,0.30])*(mist*mband*0.55)[...,None]*np.exp(-((X-x0)/380)**2)[...,None])

    # ---- bloom: light bleeds past its edges
    lum=img.max(-1)*np.where((Y>yf)&(Y<WL),0.6,1.0)
    bright=np.clip(lum-0.55,0,None)[...,None]*img
    for s,w in ((6,.55),(24,.45),(80,.35)):
        img+= np.stack([gaussian_filter(bright[...,k],s) for k in range(3)],-1)*w*2
    # soft halo around the whole doorway
    halo=np.exp(-(np.maximum(sd_frame,0)/160)**1.2)*0.16
    img+= GREEN*halo[...,None]

    # ---- dust in the light
    for _ in range(260):
        px=rng.normal(x0,120); py=rng.uniform(apex-60,WL)
        d=np.hypot(px-x0,(py-(yf-60))*0.7); b=np.exp(-d/180)
        if b<0.08: continue
        r=rng.uniform(0.6,1.8); yy,xx=int(py),int(px)
        if 0<=yy<N and 0<=xx<N:
            y0,y1=max(0,yy-4),min(N,yy+5); x1_,x2_=max(0,xx-4),min(N,xx+5)
            g=np.exp(-((Y[y0:y1,x1_:x2_]-py)**2+(X[y0:y1,x1_:x2_]-px)**2)/(2*r*r))
            img[y0:y1,x1_:x2_]+= (HOT*b*rng.uniform(.4,1))[None,None,:]*g[...,None]

    # ---- vignette, tone map, grain
    v=np.hypot((X-x0)/N,(Y-560)/N)
    img*= np.clip(1.15-v*1.25,0.25,1)[...,None]
    img=1-np.exp(-img*1.35)            # soft filmic roll-off
    img=np.clip(img,0,1)**(1/1.08)
    grain=(np.random.default_rng(9).normal(0,1,(N,N)).astype(np.float32))
    img+= (grain*0.018)[...,None]
    img=np.clip(img,0,1)

    return Image.fromarray((img * 255).astype(np.uint8))


def close_up(scene):
    """The doorway alone, for the smallest sizes."""
    return scene.crop((262, 270, 762, 770)).resize((N, N), Image.LANCZOS)


def plate(scene):
    """The scene on the macOS plate, with its shadow, as a 1024 RGBA image."""
    inset, side, radius = 100, 824, 185
    out = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([inset, inset + 12, inset + side, inset + side + 12], radius, fill=(0, 0, 0, 128))
    out.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(28)))
    mask = Image.new("L", (N * 4, N * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([inset * 4, inset * 4, (inset + side) * 4, (inset + side) * 4], radius * 4, fill=255)
    mask = mask.resize((N, N), Image.LANCZOS)
    art = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    art.paste(scene.resize((side, side), Image.LANCZOS).convert("RGBA"), (inset, inset))
    out.paste(art, (0, 0), mask)
    return out


def main():
    scene = paint()
    big, small = plate(scene), plate(close_up(scene))
    big.save(os.path.join(RES, "icon.png"))
    with tempfile.TemporaryDirectory() as tmp:
        iconset = os.path.join(tmp, "icon.iconset")
        os.mkdir(iconset)
        for px in (16, 32, 64, 128, 256, 512, 1024):
            src = small if px <= 32 else big
            img = src.resize((px, px), Image.LANCZOS)
            if px <= 512:
                img.save(os.path.join(iconset, f"icon_{px}x{px}.png"))
            if px >= 32:
                img.save(os.path.join(iconset, f"icon_{px // 2}x{px // 2}@2x.png"))
        subprocess.run(["iconutil", "-c", "icns", iconset, "-o", os.path.join(RES, "icon.icns")], check=True)
    # Windows draws icons edge to edge: the plate cropped close.
    crop = big.crop((100, 100, 924, 924))
    crop_small = small.crop((100, 100, 924, 924))
    ico = [crop_small.resize((s, s), Image.LANCZOS) if s <= 32 else crop.resize((s, s), Image.LANCZOS) for s in (16, 24, 32, 48, 256)]
    ico[-1].save(os.path.join(RES, "icon.ico"), sizes=[(i.width, i.height) for i in ico], append_images=ico[:-1])
    # The web app's icons, full bleed.
    scene.resize((180, 180), Image.LANCZOS).save(os.path.join(WEB, "apple-touch-icon.png"))
    scene.resize((192, 192), Image.LANCZOS).save(os.path.join(WEB, "icon-192.png"))
    scene.resize((512, 512), Image.LANCZOS).save(os.path.join(WEB, "icon-512.png"))
    print("wrote resources/icon.png, icon.icns, icon.ico and web apple-touch-icon.png, icon-192.png, icon-512.png")


if __name__ == "__main__":
    main()
