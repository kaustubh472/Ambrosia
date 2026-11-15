"""Reproduce complete project geometry from PDF paths and image clipping paths.
Requires PyMuPDF, shapely, Pillow and numpy. Never modifies inventory or legacy IDs.
"""
from pathlib import Path
import json,math,re,hashlib,collections,html,io,base64,copy
import fitz,numpy as np
from PIL import Image
from shapely.geometry import Polygon,Point,box
from shapely.ops import unary_union
from shapely.strtree import STRtree
import xml.etree.ElementTree as ET
ROOT=Path(__file__).resolve().parent.parent
SOURCE=ROOT/'sectar 5   map joint new.pdf'
DOC=fitz.open(SOURCE);PAGE=DOC[0];W,H=PAGE.rect.width,PAGE.rect.height
NS='{http://www.w3.org/2000/svg}';XL='{http://www.w3.org/1999/xlink}href'
OUT=ROOT/'public/project';OUT.mkdir(exist_ok=True)
SHA=hashlib.sha256(SOURCE.read_bytes()).hexdigest()

def number(v):return f'{v:.4f}'.rstrip('0').rstrip('.')
def xy(p):return f'{number(p.x)} {number(p.y)}'
def drawing_path(d):
 commands=[];rings=[];ring=[];last=None;start=None
 def finish():
  nonlocal ring,last,start
  if ring:
   rings.append(ring);ring=[]
  last=None;start=None
 for item in d['items']:
  kind=item[0]
  if kind=='re':
   finish();r=item[1];points=[r.tl,r.tr,r.br,r.bl]
   if item[2]<0:points.reverse()
   commands.append('M'+' L'.join(xy(p) for p in points)+' Z');rings.append([(p.x,p.y) for p in points]+[(points[0].x,points[0].y)]);continue
  if kind=='qu':
   finish();q=item[1];points=[q.ul,q.ur,q.lr,q.ll];commands.append('M'+' L'.join(xy(p) for p in points)+' Z');rings.append([(p.x,p.y) for p in points]+[(points[0].x,points[0].y)]);continue
  if kind not in ['l','c']:continue
  a=item[1]
  if last is None or abs(a-last)>.02:
   finish();start=a;commands.append('M'+xy(a));ring=[(a.x,a.y)]
  if kind=='l':
   end=item[2];commands.append('L'+xy(end));ring.append((end.x,end.y))
  else:
   a,b,c,end=item[1:];commands.append('C'+' '.join(xy(p) for p in [b,c,end]))
   for j in range(1,33):
    t=j/32;ring.append(tuple((1-t)**3*a[k]+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*end[k] for k in [0,1]))
  last=end
  if start is not None and abs(last-start)<.02:
   commands.append('Z');finish()
 if ring:
  if d.get('closePath') or d['type'] in ['f','fs','clip']:commands.append('Z');ring.append(ring[0])
  finish()
 return ' '.join(commands),rings

def shape_of(rings):
 polys=[]
 for ring in rings:
  if len(ring)>=4 and math.dist(ring[0],ring[-1])<.1:
   p=Polygon(ring)
   if not p.is_valid:p=p.buffer(0)
   if not p.is_empty:polys.append(p)
 return unary_union(polys) if polys else None

# Broad reviewed inclusion envelopes only exclude brochure material; they do not
# alter extracted paths or claim sector/ownership boundaries.
WEST=[(8,1410),(78,1040),(1060,365),(1700,230),(2410,250),(2340,900),(1920,1080),(1920,865),(1690,905),(1760,1280),(1590,1470),(1445,1970),(1150,1980),(1110,1810),(965,1890),(965,2230),(420,2190),(570,1880),(1120,1780),(1020,1530),(995,1420),(355,1660),(345,1380)]
CENTRE=[(1490,1270),(2220,1020),(2400,1190),(2340,1390),(2000,1640),(1930,1840),(1590,1860)]
REGIONS=unary_union([Polygon(WEST),Polygon(CENTRE),box(1930,1560,2370,2350),Polygon([(2310,1200),(3280,660),(3355,1230),(2330,1390)])]).buffer(8)
# Full source SVG is transient; the output contains only selected paths, no photos.
svg=ET.fromstring(PAGE.get_svg_image(text_as_path=True));parents={c:p for p in svg.iter() for c in p};by_id={e.get('id'):e for e in svg.iter() if e.get('id')}
road_sizes=set();road_images=[]
for image in PAGE.get_images():
 xref,_,w,h,*_=image
 if min(w,h)<180:continue
 pix=fitz.Pixmap(DOC,xref)
 if pix.colorspace is None:continue
 pix=fitz.Pixmap(fitz.csRGB,pix);a=np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,pix.n)[::10,::10,:3].astype(float)
 score=((a.max(2)-a.min(2)<15)&(a.mean(2)>55)&(a.mean(2)<195)).mean()
 if score>.65:
  road_sizes.add((str(w),str(h)));road_images.append(dict(xref=xref,width=w,height=h,neutralTextureFraction=round(float(score),4)))
road_paths=[];clip_ids=set()
for im in svg.iter(NS+'image'):
 if (im.get('width'),im.get('height')) not in road_sizes:continue
 parent=parents.get(im)
 while parent is not None:
  clip=parent.get('clip-path')
  if clip:
   clip_id=clip[5:-1]
   if clip_id not in clip_ids:
    clip_ids.add(clip_id)
    for path in by_id[clip_id].iter(NS+'path'):
     road_paths.append(dict(id='road-'+clip_id,path=path.get('d'),transform=path.get('transform',''),sourceRef=f'PDF page 1, vector clipping path {clip_id}',review='source-extracted'))
   break
  parent=parents.get(parent)

DRAWINGS=PAGE.get_drawings()
# Reviewed vector access roads and the national highway are outside the texture clips.
for index in [4261,4325,4394,4395,4445,6293,6319,6320,6321]:
 d=DRAWINGS[index];path,_=drawing_path(d)
 road_paths.append(dict(id=f'road-drawing-{index}',path=path,transform='',strokeWidth=d.get('width') if d['type']=='s' else None,sourceRef=f'PDF page 1, access road drawing {index}',review='source-position-reviewed'))
paths=[];candidates=[];exclusions=collections.Counter();seen=set()
for index,d in enumerate(DRAWINGS):
 if d['type'] not in ['s','fs'] or d.get('color') is None:continue
 if max(d['color'])>.25:continue
 path,rings=drawing_path(d);geom=shape_of(rings)
 if geom is None:exclusions['open_strokes']+=1;continue
 if not (60<geom.area<18000) or geom.geom_type!='Polygon':exclusions['non_parcel_scale_or_compound']+=1;continue
 if not REGIONS.covers(geom.representative_point()):exclusions['outside_reviewed_project_regions']+=1;continue
 key=geom.normalize().wkb_hex
 if key in seen:continue
 seen.add(key)
 coords=[[round(x,4),round(y,4)] for x,y in geom.exterior.coords[:-1]]
 candidates.append(dict(id=f'source-path-{index}',path=path,polygon=coords,sourceRef=f'PDF page 1, drawing {index}',drawingIndex=index,number=None,sector=None,review='sector-unresolved',inventoryId=None,labelAnchor=None))
 paths.append((geom,index))

# All numeric source text is considered; spatial containment determines candidates.
text_labels=[];map_labels=[];seen_labels=set()
for block in PAGE.get_text('rawdict')['blocks']:
 for line in block.get('lines',[]):
  angle=math.degrees(math.atan2(line['dir'][1],line['dir'][0]))
  for span in line['spans']:
   raw=''.join(c['c'] for c in span['chars']).strip();r=fitz.Rect(span['bbox']);centre=[(r.x0+r.x1)/2,(r.y0+r.y1)/2]
   if re.search(r'ROAD|PANDHAN|HIGHWAY|SECTOR[- ]',raw,re.I):
    if (raw,tuple(round(v,1) for v in centre)) in seen_labels:continue
    seen_labels.add((raw,tuple(round(v,1) for v in centre)))
    label=raw
    if '930' in raw:label='ROAD - WIDTH TO VERIFY'
    label=label.replace('FET ','FEET ').replace('FEETWIDE','FEET WIDE')
    map_labels.append(dict(text=label,sourceText=raw,x=centre[0],y=centre[1],angle=angle,kind='sector' if 'SECTOR' in raw else 'road',needsReview='VERIFY' in label))
   groups=[];group=[]
   for ch in span['chars']:
    if ch['c'].isspace():
     if group:groups.append(group);group=[]
    else:group.append(ch)
   if group:groups.append(group)
   for chars in groups:
    text=''.join(c['c'] for c in chars)
    if not text.isdigit():continue
    rect=fitz.Rect(chars[0]['bbox'])
    for ch in chars[1:]:rect|=fitz.Rect(ch['bbox'])
    anchor=[(rect.x0+rect.x1)/2,(rect.y0+rect.y1)/2]
    text_labels.append(dict(number=int(text),anchor=anchor,color=span['color'],font=span['font'],size=span['size'],bbox=list(rect),angle=angle))

# Existing reviewed matches remain authoritative and immutable. Match new source
# paths by overlap, never by number alone or proximity to a sector label.
legacy=json.loads((ROOT/'public/source-boundary-evidence.json').read_text())
config=json.loads((ROOT/'src/data/map-config.json').read_text())
legacy_shapes=[]
for n,b in legacy.items():
 points=[(x/config['scale']+config['cropPdfPoints'][0],(config['height']-y)/config['scale']+config['cropPdfPoints'][1]) for y,x in b['polygon']]
 legacy_shapes.append((str(n),Polygon(points).buffer(0)))
legacy_tree=STRtree([g for _,g in legacy_shapes])
label_tree=STRtree([Point(l['anchor']) for l in text_labels])
parcel_tree=STRtree([g for g,_ in paths])
for f,(geom,_) in zip(candidates,paths):
 hits=[text_labels[int(i)] for i in label_tree.query(geom,predicate='covers')]
 # Source plot numbers use the dark source ink. Areas are red; retaining both
 # as evidence avoids promoting an area or promotional number into a plot ID.
 plot_hits=[l for l in hits if l['color']==3089539]
 if len(plot_hits)==1:f.update(number=plot_hits[0]['number'],labelAnchor=plot_hits[0]['anchor'])
 f['numericEvidence']=hits
 for old_index in legacy_tree.query(geom,predicate='intersects'):
  n,old=legacy_shapes[int(old_index)]
  overlap=geom.intersection(old).area/max(geom.area,old.area)
  if overlap>.985:
   f.update(inventoryId='5-'+n,number=int(n),sector=5,review='legacy-source-matched');break

# Preserve the nine reviewed legacy outlines whose stroke colours/geometry differ
# from the general candidate pass. Existing reviews outrank heuristic detection.
linked={p['inventoryId'] for p in candidates if p['inventoryId']}
for n,b in legacy.items():
 if '5-'+n in linked:continue
 index=int(b['provenance'].rsplit(' ',1)[1]);d=DRAWINGS[index];path,rings=drawing_path(d)
 geom=next(g for number,g in legacy_shapes if number==n)
 candidates.append(dict(id=f'source-path-{index}',path=path,polygon=[[round(x,4),round(y,4)] for x,y in geom.exterior.coords[:-1]],sourceRef=b['provenance'],drawingIndex=index,number=int(n),sector=5,review='legacy-source-matched',inventoryId='5-'+n,labelAnchor=b['label']['anchor'],numericEvidence=[]))
 paths.append((geom,index))
parcel_tree=STRtree([g for g,_ in paths])

# Keep exact vector outlines of plot numbers that were converted to curves in
# the source PDF. No OCR guess is necessary for faithful display.
label_paths=[]
for index,d in enumerate(DRAWINGS):
 if d['type']!='f' or d.get('fill') is None or max(d['fill'])>.3:continue
 rect=d['rect']
 if not (2<rect.height<15 and 1<rect.width<60):continue
 centre=Point((rect.x0+rect.x1)/2,(rect.y0+rect.y1)/2)
 if not len(parcel_tree.query(centre,predicate='covered_by')):continue
 path,_=drawing_path(d);label_paths.append(dict(path=path,drawingIndex=index))

LANDMARKS=[
 dict(id='club-house',name='Club House',kind='clubhouse',anchor=[1232,435],labelSource='CLUB HOUSE AREA',sourceLabelAnchor=[1154.05,503.25],areaClip=[1067.8,338.9,1427.1,536.1],priority=1),
 dict(id='party-lawn',name='Party Lawn',kind='lawn',anchor=[1038,462],labelSource='PARTY LAWN',sourceLabelAnchor=[1040.7,487.45],priority=2),
 dict(id='statue-of-liberty',name='Statue of Liberty',kind='monument',anchor=[925,1245],labelSource='STATUE OF / LIBERTY',sourceLabelAnchor=[846.1,1201.75],areaClip=[776.1,1031.2,1038,1432.9],priority=1),
 dict(id='taj-mahal',name='Taj Mahal',kind='monument',anchor=[2237,1770],labelSource='TAJ MAHAL',sourceLabelAnchor=[2238.25,1814.2],areaClip=[2190,1700,2310,1830],priority=1),
 dict(id='adventure-water-park',name='Adventure Park & Water Park',kind='waterpark',anchor=[1850,1610],labelSource='ADVENTURE PARK & WATER PARK',sourceLabelAnchor=[1817.5,1611.55],areaClip=[1765.7,1494.9,1995.1,1694.8],priority=1),
]
for place in LANDMARKS:
 place.update(sourceRef=f'PDF page 1, {place["labelSource"]}; marker visually located within source artwork',review='source-position-reviewed',description='Shown in the supplied project layout. Construction and operating status are not verified.')
# Reviewed camera extents, not cadastral boundaries or parcel-sector assignments.
SECTORS=[dict(id=1,anchor=[3225,1210],bounds=[2310,670,3360,1390],sourceRef='PDF page 1, SECTOR 01 annotation, visual review'),dict(id=2,anchor=[2148.53,2340.88],bounds=[1930,1560,2370,2350],sourceRef='PDF page 1, SECTOR-2 label'),dict(id=3,anchor=[1584.64,1679.5],bounds=[1500,1030,2370,1850],sourceRef='PDF page 1, SECTOR-3 label'),dict(id=4,anchor=[1816.27,915.18],bounds=[1370,245,2400,1060],sourceRef='PDF page 1, SECTOR-4 label'),dict(id=5,anchor=[1434.69,1489.38],bounds=[10,380,1590,2230],sourceRef='PDF page 1, SECTOR-5 label; legacy camera extent'),dict(id=6,anchor=[1211.24,330.74],bounds=[990,240,1440,555],sourceRef='PDF page 1, SECTOR-6 label')]

# Water is preserved from blue source geometry, not inferred from brochure photos.
water_paths=[]
for index,d in enumerate(DRAWINGS):
 if not d.get('fill'):continue
 red,green,blue=d['fill']
 if blue>.5 and green>.35 and red<.2 and d['rect'].get_area()>2500:
  path,_=drawing_path(d);water_paths.append(dict(id=f'water-{index}',path=path,sourceRef=f'PDF page 1, blue water drawing {index}'))

# This reviewed pattern clip is the canal crossing the western project wing.
# Other pattern fills are landscaping or landmark artwork, not water.
western_canal=by_id['clip_197']
for p in western_canal.iter(NS+'path'):
 water_paths.append(dict(id='water-western-canal',path=p.get('d'),transform=p.get('transform',''),sourceRef='PDF page 1, canal texture clipping path clip_197'))
# Amenity silhouettes use the original photo clipping paths, recoloured to
# restrained green. Photographs and brochure gallery assets are excluded.
space_paths=[]
for place in LANDMARKS:
 point=fitz.Point(*place['anchor']);image_candidates=[]
 for image in PAGE.get_images():
  xref,_,w,h,*_=image
  if min(w,h)<100:continue
  for rect in PAGE.get_image_rects(xref):
   if rect.contains(point) and 2000<rect.get_area()<300000:
    image_candidates.append((rect.get_area(),str(w),str(h)))
 if not image_candidates:continue
 _,width,height=min(image_candidates)
 for im in svg.iter(NS+'image'):
  if im.get('width')!=width or im.get('height')!=height:continue
  parent=parents.get(im);local_clips=[]
  while parent is not None:
   reference=parent.get('clip-path')
   if reference:
    cid=reference[5:-1]
    if cid not in ['clip_0','clip_1']:local_clips.append(cid)
   parent=parents.get(parent)
  if not local_clips:continue
  # Use the outer artwork silhouette, not an inner rectangular image crop.
  clip_id=local_clips[-1]
  for path in by_id[clip_id].iter(NS+'path'):
   space_paths.append(dict(id=place['id'],path=path.get('d'),transform=path.get('transform',''),sourceRef=f'PDF page 1, amenity artwork vector clipping path {clip_id}'))
  break

def svg_file(name,body):
 (OUT/name).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><title>Full project source-derived {html.escape(name)}</title>'+body+'</svg>',encoding='utf-8')
road_svg=[]
for p in road_paths:
 if p.get('strokeWidth'):
  for width,color in [(p['strokeWidth']+1.4,'#bfc6b8'),(p['strokeWidth'],'#fbfaf3')]:
   road_svg.append(f'<path d="{p["path"]}" fill="none" stroke="{color}" stroke-width="{width}"/>')
 else:
  road_svg.append(f'<path d="{p["path"]}" transform="{p["transform"]}" fill="#fbfaf3" stroke="#bfc6b8" stroke-width=".7" fill-rule="nonzero"/>')
svg_file('roads.svg',''.join(road_svg))
svg_file('parcels.svg',''.join(f'<path d="{p["path"]}" fill="#dce1da" stroke="#96a38e" stroke-width=".65" fill-rule="nonzero"/>' for p in candidates))
svg_file('water.svg',''.join(f'<path d="{p["path"]}" transform="{p.get("transform","")}" fill="#a8d6df" stroke="#78b7c6" stroke-width=".6"/>' for p in water_paths))
svg_file('spaces.svg',''.join(f'<path d="{p["path"]}" transform="{p["transform"]}" fill="#d1dfbf" stroke="#9ab182" stroke-width=".8"/>' for p in space_paths))
# Native PDF text plus source curve outlines. Source areas stay in evidence, not labels.
text_svg=''.join(f'<text x="{l["anchor"][0]}" y="{l["anchor"][1]}" text-anchor="middle" dominant-baseline="middle" transform="rotate({l["angle"]} {l["anchor"][0]} {l["anchor"][1]})" font-family="Arial" font-size="7" fill="#43543c">{l["number"]}</text>' for l in text_labels if l['color']==3089539 and len(parcel_tree.query(Point(l['anchor']),predicate='covered_by')))
svg_file('plot-labels.svg',text_svg+''.join(f'<path d="{p["path"]}" fill="#43543c" fill-rule="nonzero"/>' for p in label_paths))
# Combined static reference is useful for alignment QA and source audit.
svg_file('clean-map.svg','<rect width="100%" height="100%" fill="#e7ebdf"/>'+''.join((OUT/f).read_text().split('</title>',1)[1].rsplit('</svg>',1)[0] for f in ['roads.svg','spaces.svg','water.svg','parcels.svg','plot-labels.svg']))
runtime=dict(width=W,height=H,sourceSha256=SHA,coordinateSystem='Full PDF page points, x right, y down; map boundary converts y once',parcels=[{k:v for k,v in p.items() if k not in ['path','numericEvidence']} for p in candidates],landmarks=LANDMARKS,sectors=SECTORS,labels=map_labels)
(OUT/'features.json').write_text(json.dumps(runtime,separators=(',',':')))
# Small static catalog enables landmark search before the geometry payload loads.
(ROOT/'src/data/project-places.json').write_text(json.dumps(dict(landmarks=LANDMARKS,sectors=SECTORS),indent=2))
report=dict(sourceFile=SOURCE.name,sourceSha256=SHA,page=1,pageSize=[W,H],method='Original PDF vector paths and original vector clipping paths around neutral road textures. Native text and outlined label paths retained.',counts=dict(parcels=len(candidates),legacyLinked=sum(bool(p['inventoryId']) for p in candidates),unresolvedSector=sum(not p['inventoryId'] for p in candidates),roadFootprints=len(road_paths),roadTextures=len(road_images),waterFeatures=len(water_paths),outlinedLabels=len(label_paths),nativeNumericCandidates=len(text_labels),landmarks=len(LANDMARKS)),excludedDrawingCounts=dict(exclusions),roadTextureEvidence=road_images,roadPaths=road_paths,waterPaths=water_paths,spacePaths=space_paths,parcels=candidates,landmarks=LANDMARKS,sectors=SECTORS,issues=['Sector memberships outside existing reviewed inventory links remain unresolved; no nearest-label assignment.', 'Legacy Sector 5 IDs and bookings are retained; source also labels Sector 6.', 'Dinosaur Park is pictured in the promotional gallery only; no source-located marker added.', 'Source printed numbers beyond 906 are retained; no hardcoded number limit is applied.', 'Existing 43/44 source overlap and duplicate 770 label remain documented in the legacy audit.'])
(OUT/'extraction-report.json').write_text(json.dumps(report,indent=2))
import shutil
shutil.copyfile(SOURCE,OUT/'source-layout.pdf')
print(json.dumps(report['counts'],indent=2))
