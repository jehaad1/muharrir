"""Draws every logo again: python3 brand/build.py <folder with JF Qantara> <output folder>. Needs uharfbuzz and fonttools."""
import sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
D=sys.argv[1]
import glob
f=[x for x in glob.glob(D+'/**/*Qantara-Bold.ttf',recursive=True)][0]
tt=TTFont(f);gs=tt.getGlyphSet();face=hb.Face(open(f,'rb').read());font=hb.Font(face)
def word(t,size,x,base,track=0):
    b=hb.Buffer();b.add_str(t);b.guess_segment_properties();hb.shape(font,b)
    k=size/tt['head'].unitsPerEm;p=SVGPathPen(gs,ntos=lambda v:f'{v:.2f}'.rstrip('0').rstrip('.'));cx=0
    for i,pos in zip(b.glyph_infos,b.glyph_positions):
        n=tt.getGlyphName(i.codepoint);gs[n].draw(TransformPen(p,(k,0,0,-k,x+(cx+pos.x_offset)*k,base-pos.y_offset*k)));cx+=pos.x_advance+track/k
    return p.getCommands(),cx*k-track
OUT=sys.argv[2]
BLUE='M29 8H20a14 14 0 0 0 0 28h1.500v16.500a3.750 3.750 0 0 0 7.500 0z'.replace('00v','v').replace('.500','.5').replace('.750','.75')
RED='M35 8h9a14 14 0 0 1 0 28h-1.5v16.5a3.75 3.75 0 0 1-7.5 0z'
def mark(b,r,t=''):return f'<g{t}><path d="{BLUE}" fill="{b}"/><path d="{RED}" fill="{r}"/></g>'
def svg(n,w,h,body,title):
    open(f'{OUT}/{n}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.4g} {h:.4g}" role="img" aria-label="{title}">{body}</svg>\n')
C={'':('#1d49d6','#ee4128','#12172b'),'-on-dark':('#86a1ff','#ff7d66','#ffffff'),'-white':('#fff','#fff','#fff'),'-ink':('#12172b','#12172b','#12172b')}
for s,(b,r,i) in C.items():
    svg('mark'+s,64,64,mark(b,r),'Muharrir')
    en,we=word('Muharrir',46,68,49,-.6);ar,wa=word('محرّر',46,0,49)
    svg('logo'+s,68+we+6,64,mark(b,r)+f'<path d="{en}" fill="{i}"/>','Muharrir')
    ar,wa=word('محرّر',50,6,46);svg('logo-ar'+s,wa+12+62,64,mark(b,r,f' transform="translate({wa+10:.2f} 0)"')+f'<path d="{ar}" fill="{i}"/>','محرّر')
    ar2,wa2=word('محرّر',50,68+we+18,46);svg('logo-both'+s,68+we+18+wa2+6,64,mark(b,r)+f'<path d="{en}" fill="{i}"/><path d="{ar2}" fill="{i}"/>','Muharrir محرّر')
svg('icon',512,512,'<path d="M0 0h256v512H0z" fill="#1d49d6"/><path d="M256 0h256v512H256z" fill="#ee4128"/>'+mark('#fff','#fff',' transform="translate(64 68) scale(6)"'),'Muharrir')
