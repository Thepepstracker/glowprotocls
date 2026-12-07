# Supplier sites label (7 Dec 2026): wipes the Glow box behind the vial and puts the site's own label on our vial photo.
from PIL import Image,ImageDraw,ImageFilter,ImageFont
import sys
import os
SRC=os.path.join(os.path.dirname(__file__),'../../img/bpc-157-5-mg.jpg')
F='/usr/share/fonts/opentype/inter/'
def font(w,s):return ImageFont.truetype(F+{'b':'Inter-Bold.otf','x':'Inter-ExtraBold.otf','s':'Inter-SemiBold.otf','m':'Inter-Medium.otf'}[w],s)
L=(252,385,633,968)
def make(site,name,dom,acc,acc2,out):
    im=Image.open(SRC).convert('RGB')
    # 1) clean the box behind the vial (left side): remove its printed text/logo
    reg=(0,100,248,660);part=im.crop(reg);px=part.load();W,Hh=part.size
    import statistics
    for y in range(Hh):
        row=sorted((px[x,y] for x in range(W)),key=lambda c:sum(c))
        keep=row[int(W*0.55):int(W*0.95)] # the bright paper, not the dark/gold print
        c=tuple(int(statistics.mean(v[i] for v in keep)) for i in range(3))
        for x in range(W):px[x,y]=c
    part=part.filter(ImageFilter.GaussianBlur(3));im.paste(part,reg[:2])
    # soft blend seam at the vial edge
    # 2) our label
    w,h=L[2]-L[0],L[3]-L[1];lab=Image.new('RGB',(w,h),'#f8f7f3');d=ImageDraw.Draw(lab)
    # top: mark + name
    d.rounded_rectangle((26,30,92,96),radius=16,fill=acc)
    cx,cy=59,63;pts=[(cx,cy-24),(cx+7,cy-7),(cx+24,cy),(cx+7,cy+7),(cx,cy+24),(cx-7,cy+7),(cx-24,cy),(cx-7,cy-7)];d.polygon(pts,fill=acc2)
    words=name.upper().split(' ');f1=font('x',40 if len(name)<16 else 34)
    d.text((108,28),words[0],font=f1,fill='#17181c');d.text((108,68),' '.join(words[1:]) or '',font=font('m',30),fill='#3a3c42')
    d.line((26,120,w-26,120),fill='#d9d6cf',width=2)
    d.text((w/2,146),'RESEARCH PEPTIDES',font=font('s',22),fill=acc,anchor='mm')
    # name/mg are printed by the page (overlay) between y 180 and 330
    d.text((w/2,360),'LYOPHILIZED POWDER',font=font('m',20),fill='#8a8c92',anchor='mm')
    d.rectangle((26,392,w-26,436),fill='#17181c');d.text((w/2,414),'FOR RESEARCH USE ONLY',font=font('b',22),fill='#ffffff',anchor='mm')
    d.text((w/2,462),'Not for human or animal use',font=font('m',18),fill='#6b6e76',anchor='mm')
    d.text((w/2,505),dom,font=font('s',20),fill='#17181c',anchor='mm')
    d.rectangle((0,h-40,w,h-18),fill=acc)
    # cylinder shading: darker toward the left/right edges, a soft highlight left of center
    sh=Image.new('L',(w,1));
    for x in range(w):
        t=abs((x-w*0.45)/(w*0.55));v=int(255-min(1,t**2.2)*46)
        sh.putpixel((x,0),v)
    sh=sh.resize((w,h));lab=Image.composite(lab,Image.new('RGB',(w,h),'#000000'),sh)
    hl=Image.new('L',(w,h),0);hd=ImageDraw.Draw(hl);hd.rectangle((int(w*0.24),0,int(w*0.34),h),fill=26);hl=hl.filter(ImageFilter.GaussianBlur(18))
    lab=Image.composite(Image.new('RGB',(w,h),'#ffffff'),lab,hl)
    # keep the original label's soft top/bottom edges: paste with a feathered mask
    m=Image.new('L',(w,h),255).filter(ImageFilter.GaussianBlur(0))
    im.paste(lab,(L[0],L[1]),m)
    if out:im.save(out,'WEBP',quality=88,method=6)
    return im
if __name__=='__main__':
 for a in sys.argv[1:]:
    site,name,dom,acc,acc2=a.split('|');make(site,name,dom,acc,acc2,os.path.join(os.path.dirname(__file__),'../../store-next/supply-assets/vial-'+site+'.webp'))
