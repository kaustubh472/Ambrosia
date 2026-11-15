"""Trace neutral-grey road surfaces from the source plan, preserving holes and evidence."""
from pathlib import Path
import json,cv2,numpy as np
root=Path(__file__).resolve().parent.parent
bounds=json.loads((root/'src/data/boundaries.json').read_text());meta=json.loads((root/'src/data/map-config.json').read_text())
def extract(name,image,full=False):
 im=cv2.imread(str(root/'public'/image));rgb=cv2.cvtColor(im,cv2.COLOR_BGR2RGB).astype(np.int16)
 low=rgb.min(axis=2);high=rgb.max(axis=2);mean=rgb.mean(axis=2)
 mask=((high-low<=20)&(mean>=55)&(mean<=195)).astype(np.uint8)*255
 # Close small dashed lane markings; remove every known parcel interior afterwards.
 mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
 for p in bounds.values():
  if full:points=[[(x/meta['scale'])+meta['cropPdfPoints'][0],((meta['height']-y)/meta['scale'])+meta['cropPdfPoints'][1]] for y,x in p['polygon']]
  else:points=[[x,meta['height']-y] for y,x in p['polygon']]
  cv2.fillPoly(mask,[np.rint(points).astype(np.int32)],0)
 mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((7,7),np.uint8))
 count,components,stats,_=cv2.connectedComponentsWithStats(mask)
 retained=np.zeros_like(mask);retained_count=0
 for i in range(1,count):
  area=stats[i,cv2.CC_STAT_AREA];width=stats[i,cv2.CC_STAT_WIDTH];height=stats[i,cv2.CC_STAT_HEIGHT]
  if area>=20000 and max(width,height)>=70:
   retained[components==i]=255;retained_count+=1
 contours,hierarchy=cv2.findContours(retained,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
 paths=[]
 for contour in contours:
  if abs(cv2.contourArea(contour))<10:continue
  points=cv2.approxPolyDP(contour,1,True).reshape(-1,2)
  if len(points)<3:continue
  paths.append('M'+' L'.join(f'{x},{y}' for x,y in points)+' Z')
 svgPath=' '.join(paths)
 data=dict(sourceImage=image,method='Neutral-grey source road surface segmentation; connected components; known parcel interiors excluded',thresholds=dict(maxChannelDifference=20,minIntensity=55,maxIntensity=195,minComponentAreaPixels=20000),components=retained_count,width=im.shape[1],height=im.shape[0],path=svgPath,review='source-derived draft; road widths come from source text, not pixel measurement')
 (root/f'public/{name}.json').write_text(json.dumps(data,separators=(',',':')))
 cv2.imwrite(str(root/f'.cache/{name}-mask.png'),retained)
 print(name,retained_count,'road surface components')
extract('sector5-roads','sector5-interactive.jpg')
extract('project-roads','layout-full.jpg',True)
