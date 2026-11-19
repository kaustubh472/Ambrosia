"""Render isolated outlined labels into repeatable Windows OCR contact sheets."""
from pathlib import Path
import json, math, hashlib
import fitz
import cv2
import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import Polygon, Point
from shapely.strtree import STRtree
from pdf_paths import drawing_path

root=Path(__file__).resolve().parent.parent
out=root/'.cache/map-ocr';out.mkdir(exist_ok=True)
source=root/'sectar 5   map joint new.pdf'
doc=fitz.open(source);page=doc[0]
features=json.loads((root/'public/project/features.json').read_text())
shapes=[Polygon(p['polygon']) for p in features['parcels']]
tree=STRtree(shapes)
records=[];images=[]
for index,d in enumerate(page.get_drawings()):
 if d['type']!='f' or not d.get('fill'):continue
 red,green,blue=d['fill'];kind='area' if red>.65 and green<.3 and blue<.2 else 'number' if max(d['fill'])<.3 else None
 r=d['rect']
 if not kind or not (2<r.height<15 and 1<r.width<60):continue
 hits=tree.query(Point((r.x0+r.x1)/2,(r.y0+r.y1)/2),predicate='covered_by')
 if not len(hits):continue
 path,_=drawing_path(d)
 svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{r.width+2}" height="{r.height+2}" viewBox="{r.x0-1} {r.y0-1} {r.width+2} {r.height+2}"><rect x="{r.x0-1}" y="{r.y0-1}" width="100%" height="100%" fill="white"/><path d="{path}" fill="black"/></svg>'
 rendered=fitz.open('svg',svg.encode());pix=rendered[0].get_pixmap(matrix=fitz.Matrix(8,8),alpha=False)
 gray=cv2.cvtColor(np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3),cv2.COLOR_RGB2GRAY)
 yy,xx=np.where(gray<150);rect=cv2.minAreaRect(np.column_stack((xx,yy)).astype(np.float32));angle=rect[2]+(90 if rect[1][0]<rect[1][1] else 0)
 if angle>90:angle-=180
 size=max(gray.shape)*2;canvas=np.full((size,size),255,np.uint8);oy=(size-gray.shape[0])//2;ox=(size-gray.shape[1])//2;canvas[oy:oy+gray.shape[0],ox:ox+gray.shape[1]]=gray
 rotated=cv2.warpAffine(canvas,cv2.getRotationMatrix2D((size/2,size/2),angle,1),(size,size),borderValue=255)
 yy,xx=np.where(rotated<180);crop=Image.fromarray(rotated[yy.min():yy.max()+1,xx.min():xx.max()+1])
 records.append(dict(drawingIndex=index,kind=kind,bbox=list(r),angle=round(angle,3),parcelIds=[features['parcels'][int(i)]['id'] for i in hits]))
 images.append(crop)

cols,rows,tw,th=8,24,220,72
for variant,height in [('a',32),('b',42)]:
 for start in range(0,len(records),cols*rows):
  sheet=Image.new('RGB',(cols*tw,rows*th),'white')
  for j,crop in enumerate(images[start:start+cols*rows]):
   w=min(tw-24,round(crop.width*height/crop.height));h=round(crop.height*w/crop.width)
   resized=crop.resize((w,h),Image.Resampling.LANCZOS);x=(j%cols)*tw+(tw-w)//2;y=(j//cols)*th+(th-h)//2
   sheet.paste(resized,(x,y))
   records[start+j].setdefault('tiles',{})[variant]=dict(sheet=f'{variant}-{start//(cols*rows):02d}.png',x=(j%cols)*tw,y=(j//cols)*th,width=tw,height=th)
  sheet.save(out/f'{variant}-{start//(cols*rows):02d}.png')
(out/'manifest.json').write_text(json.dumps(dict(sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),records=records),indent=2))
print(f'Prepared {len(records)} isolated vector labels, two render sizes, {math.ceil(len(records)/(cols*rows))*2} sheets')
