"""Preserve map-positioned brochure artwork using original clipping paths."""
import re,json,html
from pathlib import Path
import fitz
from PIL import Image,ImageDraw
import numpy as np
import cv2
from shapely.geometry import Point
from pdf_regions import REGIONS

NS='{http://www.w3.org/2000/svg}'
def source_bounds(path):
 nums=[float(n) for n in re.findall(r'[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?',path.get('d',''))]
 points=[fitz.Point(x,y) for x,y in zip(nums[::2],nums[1::2])]
 transform=path.get('transform','')
 if transform.startswith('matrix('):
  matrix=fitz.Matrix(*[float(n) for n in re.findall(r'[-+]?(?:\d*\.\d+|\d+)',transform)])
  points=[p*matrix for p in points]
 if not points:return None
 return fitz.Rect(min(p.x for p in points),min(p.y for p in points),max(p.x for p in points),max(p.y for p in points))

def build_artwork(page,svg,by_id,parents,road_sizes,parcels,road_paths,water_paths,out):
 w,h=page.rect.width,page.rect.height;seen=set();photos=[]
 for image in svg.iter(NS+'image'):
  if min(int(image.get('width')),int(image.get('height')))<100 or (image.get('width'),image.get('height')) in road_sizes:continue
  clips=[];parent=parents.get(image)
  while parent is not None:
   clip=parent.get('clip-path')
   if clip and clip[5:-1] not in ['clip_0','clip_1']:clips.append(clip[5:-1])
   parent=parents.get(parent)
  if not clips or clips[-1] in seen:continue
  cid=clips[-1];seen.add(cid)
  for path in by_id[cid].iter(NS+'path'):
   bounds=source_bounds(path)
   if bounds is None or bounds.width>800 or bounds.height>800 or bounds.get_area()<1000:continue
   centre=Point((bounds.x0+bounds.x1)/2,(bounds.y0+bounds.y1)/2)
   if not REGIONS.covers(centre):continue
   photos.append(dict(id=cid,path=path.get('d'),transform=path.get('transform',''),bounds=list(bounds),sourceRef=f'PDF page 1, original artwork clipping path {cid}'))
 def elements(paths,color='white'):
  return ''.join(f'<path d="{p["path"]}" transform="{p.get("transform","")}" fill="{color}" stroke="{color}" stroke-width="{p.get("strokeWidth") or .5}"/>' if not p.get('strokeWidth') else f'<path d="{p["path"]}" fill="none" stroke="{color}" stroke-width="{p["strokeWidth"]}"/>' for p in paths)
 def xml(body):return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>'
 (out/'landscaping.svg').write_text(xml(elements(photos,'#d5e2c8')))
 scale=1.4;pix=page.get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False);original=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
 # Read the dominant interior fill from the original PDF render. Dark labels
 # and boundary strokes are excluded by erosion and the modal colour bin.
 for parcel in parcels:
  if parcel.get('featureKind')!='plot':continue
  points=parcel['polygon'];xs,ys=zip(*points);left=max(0,int(min(xs)*scale));top=max(0,int(min(ys)*scale));right=min(original.width,int(max(xs)*scale)+2);bottom=min(original.height,int(max(ys)*scale)+2)
  crop=np.array(original.crop((left,top,right,bottom)));mask=Image.new('L',(right-left,bottom-top));ImageDraw.Draw(mask).polygon([(x*scale-left,y*scale-top) for x,y in points],fill=255)
  interior=cv2.erode(np.array(mask),np.ones((3,3),np.uint8),iterations=1);pixels=crop[interior>0]
  if not len(pixels):continue
  bins=pixels.astype(np.int32)//8;keys=bins[:,0]*1024+bins[:,1]*32+bins[:,2];values,counts=np.unique(keys,return_counts=True);winner=values[counts.argmax()];rgb=np.median(pixels[keys==winner],axis=0).astype(int)
  parcel['sourceFill']='#'+''.join(f'{v:02x}' for v in rgb)
 def mask_image(paths):
  document=fitz.open('svg',xml(elements(paths)).encode());mask=document[0].get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=True)
  return Image.frombytes('RGBA',(mask.width,mask.height),mask.samples).getchannel('A')
 def masked(name,paths,exclude=None):
  alpha=mask_image(paths)
  if exclude:
   alpha=Image.fromarray(np.minimum(np.array(alpha),255-np.array(mask_image(exclude))).astype(np.uint8))
  image=original.copy().convert('RGBA');image.putalpha(alpha);image.save(out/name,format='WEBP',quality=88,method=5)
 excluded=road_paths+water_paths+[p for p in parcels if p.get('featureKind') in ['plot','block','duplicate']]
 (out/'landscaping.svg').write_text(xml('<defs><mask id="landscape-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="'+str(w)+'" height="'+str(h)+'">'+elements(photos)+elements(excluded,'black')+'</mask></defs><g mask="url(#landscape-mask)">'+elements(photos,'#d5e2c8')+'</g>'))
 masked('artwork.webp',photos,excluded)
 masked('original-layout.webp',photos+road_paths+water_paths+[p for p in parcels if p.get('featureKind') not in ['block','duplicate']])
 gallery=[('water-park','Water Park',[2660,1380,2850,1518]),('adventure-park','Adventure Park',[2860,1380,3070,1518]),('dinosaur-park','Dinosaur Park',[3080,1380,3265,1518]),('seven-wonders','Miniatures of Seven Wonders',[2660,1550,2945,1742]),('club-house','Club House',[2950,1550,3270,1742])]
 (out/'gallery').mkdir(exist_ok=True)
 for identity,name,bounds in gallery:
  clip=fitz.Rect(bounds);pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),clip=clip,alpha=False);image=Image.frombytes('RGB',(pix.width,pix.height),pix.samples);image.save(out/'gallery'/f'{identity}.webp',quality=90)
 return photos,[dict(id=i,name=n,image=f'/project/gallery/{i}.webp') for i,n,_ in gallery]
