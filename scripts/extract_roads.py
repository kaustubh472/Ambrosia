"""Build joined project vector roads; retain the legacy Sector 5 raster export."""
from pathlib import Path
import json,cv2,numpy as np
from road_geometry import joined_roads, polygons, svg_path, EDGE_INK
root=Path(__file__).resolve().parent.parent
bounds=json.loads((root/'src/data/boundaries.json').read_text());meta=json.loads((root/'src/data/map-config.json').read_text())
def extract(name,image,full=False):
 if full:
  project=json.loads((root/'public/project/features.json').read_text())
  report=json.loads((root/'public/project/extraction-report.json').read_text())
  geometry=joined_roads(report['roadPaths'],project['parcels'],project['width'],project['height'],report['waterPaths']+report['spacePaths'])
  path=svg_path(geometry)
  data=dict(sourceImage=image,sourceSha256=project['sourceSha256'],method='Union source PDF vector road footprints; cover source edge ink; smooth joined surfaces; subtract exact plot, utility and space polygons last',edgeInkPdfPoints=EDGE_INK,components=len(list(polygons(geometry))),width=project['width'],height=project['height'],path=path,review='Source vector widths and genuine endings retained; no label-based road extensions')
  (root/f'public/{name}.json').write_text(json.dumps(data,separators=(',',':')))
  runtime=root/'src/data/project-map.json';layers=json.loads(runtime.read_text())
  layers['roadPath']=path
  runtime.write_text(json.dumps(layers,separators=(',',':')))
  print(name,data['components'],'joined vector road surface components')
  return
 im=cv2.imread(str(root/'public'/image));rgb=cv2.cvtColor(im,cv2.COLOR_BGR2RGB).astype(np.int16)
 low=rgb.min(axis=2);high=rgb.max(axis=2);mean=rgb.mean(axis=2)
 mask=((high-low<=20)&(mean>=55)&(mean<=195)).astype(np.uint8)*255
 # Close small dashed lane markings; remove every known parcel interior afterwards.
 mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7)))
 parcel_mask=np.zeros_like(mask)
 vector=np.zeros_like(mask)
 for p in bounds.values():
  points=[[x,meta['height']-y] for y,x in p['polygon']]
  cv2.fillPoly(parcel_mask,[np.rint(points).astype(np.int32)],255)
 mask[parcel_mask>0]=0
 mask=cv2.morphologyEx(mask,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7)))
 count,components,stats,_=cv2.connectedComponentsWithStats(mask)
 retained=np.zeros_like(mask);retained_count=0
 for i in range(1,count):
  area=stats[i,cv2.CC_STAT_AREA];width=stats[i,cv2.CC_STAT_WIDTH];height=stats[i,cv2.CC_STAT_HEIGHT]
  if area>=20000 and max(width,height)>=70:
   retained[components==i]=255;retained_count+=1
 # Blur and re-threshold the traced edge to remove staircase artifacts while
 # keeping parcel interiors clear. Road width labels remain source text only.
 retained=cv2.max(retained,vector)
 retained=cv2.morphologyEx(retained,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))
 retained=cv2.GaussianBlur(retained,(0,0),sigmaX=2.0)
 _,retained=cv2.threshold(retained,127,255,cv2.THRESH_BINARY)
 retained[parcel_mask>0]=0
 contours,hierarchy=cv2.findContours(retained,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_SIMPLE)
 paths=[]
 for contour in contours:
  if abs(cv2.contourArea(contour))<10:continue
  points=cv2.approxPolyDP(contour,2,True).reshape(-1,2)
  if len(points)<3:continue
  # Round only a short distance at each contour corner; long straight edges
  # remain straight and source junction positions remain fixed.
  corners=[]
  for i,p in enumerate(points):
   before=points[(i-1)%len(points)].astype(float);after=points[(i+1)%len(points)].astype(float);p=p.astype(float)
   a=before-p;b=after-p
   entry=p+a*min(.2,.75/max(np.linalg.norm(a),.001))
   exit=p+b*min(.2,.75/max(np.linalg.norm(b),.001))
   corners.append((entry,p,exit))
  fmt=lambda p:f'{p[0]:.3f},{p[1]:.3f}'
  commands=['M'+fmt(corners[0][0])]
  for entry,p,exit in corners:
   commands.extend(['L'+fmt(entry),'Q'+fmt(p)+' '+fmt(exit)])
  paths.append(' '.join(commands)+' Z')
 svgPath=' '.join(paths)
 data=dict(sourceImage=image,method='Neutral-grey source road surface segmentation; connected components; known parcel interiors excluded',thresholds=dict(maxChannelDifference=20,minIntensity=55,maxIntensity=195,minComponentAreaPixels=20000),components=retained_count,width=im.shape[1],height=im.shape[0],path=svgPath,review='source-derived draft; road widths come from source text, not pixel measurement')
 (root/f'public/{name}.json').write_text(json.dumps(data,separators=(',',':')))
 cv2.imwrite(str(root/f'.cache/{name}-mask.png'),retained)
 print(name,retained_count,'road surface components')
if __name__=='__main__':
 extract('sector5-roads','sector5-interactive.jpg')
 extract('project-roads','layout-full.jpg',True)
