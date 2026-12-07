# Supplier sites product photo (7 Dec 2026): our Glow vial photo relabeled per site (label.py), cut out with a saved mask
# (vial-mask.png, made once with rembg isnet-general-use), placed on a soft studio backdrop in the site's tone with a
# contact shadow and floor reflection. Run: python3 tools/supply-images/backdrop.py [shanghai|beijing|b2b]
from PIL import Image,ImageDraw,ImageFilter,ImageChops
import numpy as np,sys,importlib.util
spec=importlib.util.spec_from_file_location('m',''+__import__('os').path.join(__import__('os').path.dirname(__file__),'label.py')+'');M=importlib.util.module_from_spec(spec);spec.loader.exec_module(M)
mask=Image.open(''+__import__('os').path.join(__import__('os').path.dirname(__file__),'vial-mask.png')+'').convert('L')
A=np.asarray(mask);ys,xs=np.where(A>128);top,bot,left,right=ys.min(),ys.max(),xs.min(),xs.max()
def backdrop(w,h,c_top,c_bot,glow,glow_xy):
    a=np.linspace(0,1,h)[:,None];top=np.array(c_top)[None,None,:];bt=np.array(c_bot)[None,None,:]
    img=(top*(1-a[...,None])+bt*a[...,None])*np.ones((h,w,1));img=img.astype(float)
    yy,xx=np.mgrid[0:h,0:w];g=np.exp(-(((xx-glow_xy[0])/(w*0.42))**2+((yy-glow_xy[1])/(h*0.30))**2))
    img+=g[...,None]*np.array(glow)[None,None,:]
    v=np.exp(-(((xx-w/2)/(w*0.9))**2+((yy-h*0.45)/(h*0.85))**2));img*= (0.86+0.14*v)[...,None]
    # floor: a slightly darker band below the horizon with a soft edge
    hz=int(h*0.84);fl=np.clip((yy-hz)/60,0,1);img*=(1-0.07*fl)[...,None]
    return Image.fromarray(np.clip(img,0,255).astype('uint8'))
def make(site,labeled,c_top,c_bot,glow,out):
    w,h=labeled.size;bg=backdrop(w,h,c_top,c_bot,glow,(w*0.5,h*0.36)).convert('RGBA')
    vial=labeled.convert('RGBA');vial.putalpha(mask)
    S=0.82;vw,vh=int(w*S),int(h*S);small=vial.resize((vw,vh),Image.LANCZOS);vial=Image.new('RGBA',(w,h),(0,0,0,0));nb=int(h*0.865);vy=nb-int(bot*S);vx=(w-vw)//2;vial.alpha_composite(small,(vx,vy))
    global left,right
    bot_=nb;l_=vx+int(left*S);r_=vx+int(right*S)
    # contact shadow + long soft shadow
    sh=Image.new('L',(w,h),0);d=ImageDraw.Draw(sh);cx=(l_+r_)/2
    d.ellipse((l_-10,bot_-22,r_+10,bot_+18),fill=150);d.ellipse((cx-40,bot_-12,r_+160,bot_+34),fill=70)
    sh=sh.filter(ImageFilter.GaussianBlur(22));bg=Image.composite(Image.new('RGBA',(w,h),(20,18,16,255)),bg,sh.point(lambda v:int(v*0.55)))
    ref=vial.transpose(Image.FLIP_TOP_BOTTOM);ra=np.asarray(ref.split()[3]).astype(float)
    off=2*bot_+2-h;rows=np.arange(h)+off;fade=np.clip(1-(rows-bot_)/120,0,1)*0.22;ra=ra*fade[:,None];ref.putalpha(Image.fromarray(ra.astype('uint8')))
    layer=Image.new('RGBA',(w,h),(0,0,0,0));layer.alpha_composite(ref.crop((0,max(0,-off),w,h)),(0,max(0,off)))
    bg.alpha_composite(layer.filter(ImageFilter.GaussianBlur(1.5)))
    bg.alpha_composite(vial)
    bg.convert('RGB').save(out,'WEBP',quality=88,method=6)

SITES={'shanghai':('Shanghai Peptides','shanghaipeptides.store','#c8102e','#f3c969',(252,246,240),(236,226,218),(40,14,4)),
 'beijing':('Beijing Peptides','beijingpeptides.com','#0d6e6e','#e3b448',(240,247,245),(214,229,226),(6,26,22)),
 'b2b':('B2B Peptides','b2bpeptides.store','#2b4cc8','#7fd1c7',(241,244,250),(214,220,233),(8,14,34))}
for k in (sys.argv[1:] or SITES):
    n,d,a,a2,ct,cb,gl=SITES[k];lab=M.make(k,n,d,a,a2,None);make(k,lab,ct,cb,gl,__import__('os').path.join(__import__('os').path.dirname(__file__),'../../store-next/supply-assets/vial-'+k+'.webp'))
