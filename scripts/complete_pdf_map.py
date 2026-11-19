"""Recover source labels and individual plots from divided block outlines."""
from pathlib import Path
import json,hashlib,collections,math
from shapely import set_precision
from shapely.geometry import Polygon,Point,LineString
from shapely.ops import unary_union,polygonize
from shapely.strtree import STRtree
from pdf_paths import drawing_path
from pdf_regions import WEST,CENTRE
from shapely.geometry import box

ROOT=Path(__file__).resolve().parent.parent

def complete_parcels(parcels,paths,drawings,source_hash):
 previous=json.loads((ROOT/'public/project/features.json').read_text())
 previous_ids={(p.get('parentId'),p.get('number')):p['id'] for p in previous['parcels'] if p.get('parentId') and p.get('number') is not None} if previous.get('sourceSha256')==source_hash else {}
 recovery=json.loads((ROOT/'public/project/recovered-labels.json').read_text())
 assert recovery['sourceSha256']==source_hash,'OCR recovery belongs to another PDF'
 labels=recovery['accepted']
 anchors=[Point((r['bbox'][0]+r['bbox'][2])/2,(r['bbox'][1]+r['bbox'][3])/2) for r in labels]
 tree=STRtree(anchors)
 reviews=json.loads((ROOT/'src/data/pdf-label-reviews.json').read_text())
 utilities=[(Point((drawings[int(i)]['rect'].x0+drawings[int(i)]['rect'].x1)/2,(drawings[int(i)]['rect'].y0+drawings[int(i)]['rect'].y1)/2),name) for i,name in reviews['utilities'].items()]
 def assign(p,g):
  hits=[labels[int(i)] for i in tree.query(g,predicate='covers')]
  nums=[r for r in hits if r['kind']=='number'];values={r['value'] for r in nums}
  p['featureKind']='plot'
  if len(values)==1 and p['number'] is None:
   r=nums[0];p.update(number=r['value'],labelAnchor=[(r['bbox'][0]+r['bbox'][2])/2,(r['bbox'][1]+r['bbox'][3])/2],numberMethod=r['method'],numberReview=r['review'])
  if len(values)>1 and not p['inventoryId']:p['featureKind']='block'
  for point,name in utilities:
   if g.covers(point) and not p['inventoryId']:p.update(featureKind='utility',displayName=name)
  key=str(p['drawingIndex'])
  if key in reviews.get('parcelNumbers',{}) and not p['inventoryId']:
   point=g.representative_point();p.update(number=reviews['parcelNumbers'][key],labelAnchor=[point.x,point.y],numberMethod=reviews['method'],numberReview='source-checked')
  if key in reviews.get('parcelSectors',{}) and not p['inventoryId']:p['sector']=reviews['parcelSectors'][key]
  if key in reviews.get('namedSpaces',{}) and not p['inventoryId']:p.update(featureKind='space',displayName=reviews['namedSpaces'][key])
  evidence=list(p.get('areaEvidence',[]))
  for r in hits:
   if r['kind']!='area':continue
   evidence.append(dict(value=r['value'],text=r['text'],unit='sq ft',anchor=[(r['bbox'][0]+r['bbox'][2])/2,(r['bbox'][1]+r['bbox'][3])/2],method=r['method'],review=r['review'],sourceRef=f'PDF page 1, outlined area drawing {r["drawingIndex"]}'))
  vals={a['value'] for a in evidence}
  p.update(areaEvidence=evidence,printedAreaSqFt=next(iter(vals)) if len(vals)==1 else None,areaUnit='sq ft')
 for p,(g,_) in zip(parcels,paths):assign(p,g)
 blocks=[(p,g) for p,(g,_) in zip(parcels,paths) if p['featureKind']=='block']
 existing=[(p,g) for p,(g,_) in zip(parcels,paths) if p['featureKind']=='plot']
 existing_tree=STRtree([g for _,g in existing])
 lines=[]
 for d in drawings:
  if d['type'] not in ['s','fs'] or d.get('color') is None or max(d['color'])>.25:continue
  _,rings=drawing_path(d)
  for ring in rings:
   if len(ring)<2:continue
   points=list(ring)
   if points[0]!=points[-1]:
    for endpoint,neighbor in [(0,1),(-1,-2)]:
     a,b=points[endpoint],points[neighbor];length=math.dist(a,b)
     if length:points[endpoint]=(a[0]+(a[0]-b[0])*.03/length,a[1]+(a[1]-b[1])*.03/length)
   lines.append(set_precision(LineString(points),.01))
 additions=[]
 for face in polygonize(unary_union(lines)):
  if not 60<face.area<18000:continue
  parents=[p for p,g in blocks if g.buffer(.03).covers(face)]
  if len(parents)!=1:continue
  if any(face.intersection(existing[int(i)][1]).area/min(face.area,existing[int(i)][1].area)>.9 for i in existing_tree.query(face,predicate='intersects')):continue
  values={labels[int(i)]['value'] for i in tree.query(face,predicate='covers') if labels[int(i)]['kind']=='number'}
  if len(values)!=1:continue
  parent=parents[0];n=next(iter(values));coords=[[round(x,4),round(y,4)] for x,y in face.exterior.coords[:-1]]
  identity=previous_ids.get((parent['id'],n),f'{parent["id"]}-plot-{n}')
  p=dict(id=identity,parentId=parent['id'],path='M'+' L'.join(f'{x},{y}' for x,y in coords)+' Z',polygon=coords,sourceRef=parent['sourceRef']+' and original dividing strokes (endpoint stitching within 0.03 PDF point)',drawingIndex=parent['drawingIndex'],number=None,sector=None,inventoryId=None,review='source-dividing-strokes',labelAnchor=None,numericEvidence=[])
  assign(p,face);parcels.append(p);paths.append((face,parent['drawingIndex']));additions.append(p)
 all_tree=STRtree([g for g,_ in paths])
 for i,(p,(g,_)) in enumerate(zip(parcels,paths)):
  if p['featureKind']!='plot':continue
  for j in all_tree.query(g,predicate='intersects'):
   j=int(j);other=parcels[j]
   if j<=i or other['featureKind']!='plot' or other['inventoryId']:continue
   if g.intersection(paths[j][0]).area/max(g.area,paths[j][0].area)>.995:
    p.setdefault('aliasIds',[]).append(other['id']);other.update(featureKind='duplicate',canonicalId=p['id'])
 groups=[(1,Polygon([(2310,1200),(3280,660),(3355,1230),(2330,1390)]).buffer(3)),(2,Polygon([(1930,1670),(2135,1520),(2220,1430),(2375,1370),(2375,2350),(1930,2350)]).buffer(3)),(4,unary_union([Polygon(WEST).intersection(box(1350,230,2415,1510)),Polygon([(1060,500),(1430,500),(1445,800),(1300,780),(1060,620)])]).buffer(3)),(3,unary_union([Polygon(CENTRE),Polygon([(1110,1810),(1445,1600),(1445,1970),(1150,1980)])]).buffer(3))]
 for p,(g,_) in zip(parcels,paths):
  if p['sector'] is not None or p['featureKind']!='plot' or p['number'] is None:continue
  for sector,region in groups:
   if region.intersection(g).area/g.area>.995:
    p.update(sector=sector,sectorMethod='source-labelled plot group, visually reviewed extent');break
 return dict(recoveredNumbers=sum(bool(p.get('numberMethod')) for p in parcels),addedParcels=len(additions),blockOutlines=len(blocks),utilities=sum(p['featureKind']=='utility' for p in parcels),unreadNumbers=sum(p['featureKind']=='plot' and p['number'] is None for p in parcels),sectorAssigned=sum(p['sector'] is not None for p in parcels))
