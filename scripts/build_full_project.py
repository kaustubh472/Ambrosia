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
from road_labels import normalize_road_label
ROOT=Path(__file__).resolve().parent.parent
SOURCE=ROOT/'sectar 5   map joint new.pdf'
DOC=fitz.open(SOURCE);PAGE=DOC[0];W,H=PAGE.rect.width,PAGE.rect.height
NS='{http://www.w3.org/2000/svg}';XL='{http://www.w3.org/1999/xlink}href'
OUT=ROOT/'public/project';OUT.mkdir(exist_ok=True)
SHA=hashlib.sha256(SOURCE.read_bytes()).hexdigest()

from pdf_paths import drawing_path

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
from pdf_regions import REGIONS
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

# Sector 5 uses a tiled grey road pattern rather than a standalone road image.
# Its clipping path is the source road backdrop, beneath parcel and amenity fills.
for path in by_id['clip_189'].iter(NS+'path'):
 road_paths.append(dict(id='road-western-pattern',path=path.get('d'),transform=path.get('transform',''),sourceRef='PDF page 1, grey road texture pattern_190 clipping path clip_189',review='source-position-reviewed'))

DRAWINGS=PAGE.get_drawings()
# Reviewed vector access roads and the national highway are outside the texture clips.
# Drawing 6321 is the direction sign and pole beside the highway, not a road.
for index in [4261,4325,4394,4395,4445,6293,6319,6320]:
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
text_labels=[];area_labels=[];map_labels=[];seen_labels=set()
for block in PAGE.get_text('rawdict')['blocks']:
 for line in block.get('lines',[]):
  angle=math.degrees(math.atan2(line['dir'][1],line['dir'][0]))
  for span in line['spans']:
   raw=''.join(c['c'] for c in span['chars']).strip();r=fitz.Rect(span['bbox']);centre=[(r.x0+r.x1)/2,(r.y0+r.y1)/2]
   is_annotation=bool(re.search(r'SQ\.?\s*FT|SQ\.\s*FT|CANEL|CANNEL|OPEN SPACE|Reserved|for Cottage',raw,re.I)) and REGIONS.covers(Point(centre))
   if re.search(r'ROAD|PANDHAN|HIGHWAY|SECTOR[- ]',raw,re.I) or is_annotation:
    if any(old==raw and math.dist(centre,position)<4 for old,position in seen_labels):continue
    seen_labels.add((raw,tuple(round(v,1) for v in centre)))
    label=normalize_road_label(raw)
    map_labels.append(dict(text=label,sourceText=raw,x=centre[0],y=centre[1],angle=angle,kind='sector' if 'SECTOR' in raw else 'annotation' if is_annotation else 'road',sourceSize=span['size'],needsReview='VERIFY' in label))
   groups=[];group=[]
   for ch in span['chars']:
    if ch['c'].isspace():
     if group:groups.append(group);group=[]
    else:group.append(ch)
   if group:groups.append(group)
   for chars in groups:
    text=''.join(c['c'] for c in chars)
    is_area=span['color']==14876687 and bool(re.fullmatch(r'\d[\d,]*(?:\.\d+)?',text))
    if not text.isdigit() and not is_area:continue
    rect=fitz.Rect(chars[0]['bbox'])
    for ch in chars[1:]:rect|=fitz.Rect(ch['bbox'])
    anchor=[(rect.x0+rect.x1)/2,(rect.y0+rect.y1)/2]
    if is_area:
     area_labels.append(dict(value=float(text.replace(',','')),text=text,unit='sq ft',anchor=anchor,color=span['color'],size=span['size'],bbox=list(rect),angle=angle,sourceRef='PDF page 1, red area text '+text))
    else:text_labels.append(dict(number=int(text),anchor=anchor,color=span['color'],font=span['font'],size=span['size'],bbox=list(rect),angle=angle))

road_label_reviews=json.loads((ROOT/'src/data/road-label-reviews.json').read_text())
assert road_label_reviews['sourceSha256']==SHA,'Road label review belongs to another PDF'
map_labels.extend(road_label_reviews['labels'])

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

# Red area values are square feet. Associate only by containment and retain
# every candidate when a source parcel has multiple printed values.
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
area_tree=STRtree([Point(l['anchor']) for l in area_labels])
for f,(geom,_) in zip(candidates,paths):
 hits=[area_labels[int(i)] for i in area_tree.query(geom,predicate='covers')]
 values={l['value'] for l in hits}
 f.update(printedAreaSqFt=next(iter(values)) if len(values)==1 else None,areaUnit='sq ft',areaEvidence=hits)

from complete_pdf_map import complete_parcels
completion=complete_parcels(candidates,paths,DRAWINGS,SHA)
seed=json.loads((ROOT/'src/data/inventory.json').read_text())
grouped=collections.defaultdict(list)
for parcel in candidates:
 if parcel['featureKind']=='plot' and parcel['sector'] is not None and parcel['number'] is not None:grouped[f'{parcel["sector"]}-{parcel["number"]}'].append(parcel)
inventory_links=[]
manual_inventory_links=json.loads((ROOT/'src/data/pdf-label-reviews.json').read_text()).get('inventoryLinks',{})
for record in seed:
 hits=grouped.get(record['id'],[])
 if not hits:
  hits=[p for p in candidates if manual_inventory_links.get(str(p['drawingIndex']),{}).get('inventoryId')==record['id'] and p['featureKind']=='plot']
 if record['sector']==5 or len(hits)!=1:continue
 parcel=hits[0];parcel['inventoryMatchId']=record['id']
 inventory_links.append(dict(sourceId=parcel['id'],inventoryId=record['id'],parentId=parcel.get('parentId'),aliasIds=parcel.get('aliasIds',[])))
(ROOT/'src/data/source-inventory-links.json').write_text(json.dumps(inventory_links,indent=2))
parcel_tree=STRtree([g for g,_ in paths])

# Keep exact vector outlines of plot numbers that were converted to curves in
# the source PDF. No OCR guess is necessary for faithful display.
label_paths=[];area_paths=[]
for index,d in enumerate(DRAWINGS):
 if d['type']!='f' or d.get('fill') is None:continue
 red,green,blue=d['fill'];is_area=red>.65 and green<.3 and blue<.2
 if max(d['fill'])>.3 and not is_area:continue
 rect=d['rect']
 if not (2<rect.height<15 and 1<rect.width<60):continue
 centre=Point((rect.x0+rect.x1)/2,(rect.y0+rect.y1)/2)
 if not len(parcel_tree.query(centre,predicate='covered_by')):continue
 path,_=drawing_path(d)
 (area_paths if is_area else label_paths).append(dict(path=path,drawingIndex=index))

LANDMARKS=[
 dict(id='club-house',name='Club House',kind='clubhouse',anchor=[1232,435],labelSource='CLUB HOUSE AREA',sourceLabelAnchor=[1154.05,503.25],areaClip=[1067.8,338.9,1427.1,536.1],priority=1),
 dict(id='party-lawn',name='Party Lawn',kind='lawn',anchor=[1038,462],labelSource='PARTY LAWN',sourceLabelAnchor=[1040.7,487.45],priority=2),
 dict(id='statue-of-liberty',name='Statue of Liberty',kind='monument',anchor=[925,1245],labelSource='STATUE OF / LIBERTY',sourceLabelAnchor=[846.1,1201.75],areaClip=[776.1,1031.2,1038,1432.9],priority=1),
 dict(id='taj-mahal',name='Taj Mahal',kind='monument',anchor=[2237,1770],labelSource='TAJ MAHAL',sourceLabelAnchor=[2238.25,1814.2],areaClip=[2183.3943,1735.1968,2317.978,1897.0688],priority=1),
 dict(id='adventure-water-park',name='Adventure Park & Water Park',kind='waterpark',anchor=[1850,1610],labelSource='ADVENTURE PARK & WATER PARK',sourceLabelAnchor=[1817.5,1611.55],areaClip=[1765.7,1494.9,1995.1,1694.8],priority=1),
]
for drawing_index,name,identity in [(1603,'Electrical substation','electrical-substation'),(4892,'Water treatment plant','water-treatment-plant')]:
 rect=DRAWINGS[drawing_index]['rect']
 LANDMARKS.append(dict(id=identity,name=name,kind='utility',anchor=[(rect.x0+rect.x1)/2,(rect.y0+rect.y1)/2],labelSource='ESS' if drawing_index==1603 else 'WTP',sourceLabelAnchor=[(rect.x0+rect.x1)/2,(rect.y0+rect.y1)/2],priority=2))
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
from pdf_artwork import build_artwork
artwork,gallery=build_artwork(PAGE,svg,by_id,parents,road_sizes,candidates,road_paths,water_paths,OUT)
# The western road texture is a backdrop beneath these source-clipped amenities.
# Preserve the reviewed holes when rebuilding the complete map from the PDF.
amenity_config=json.loads((ROOT/'src/data/amenity-artwork.json').read_text(encoding='utf-8'))
for area in amenity_config['areas']:
 if area.get('boundary') and area.get('landmark'):
  space_paths=[p for p in space_paths if p['id']!=area['landmark']]
  space_paths.append(dict(area['boundary'],id=area['landmark'],sourceRef=area['sourceRef']))
 if area.get('clearsRoadBackdrop'):
  clip=next(clip for clip in artwork if clip['id']==area['clip'])
  space_paths.append(dict(clip,id='amenity-'+area['clip'],sourceRef=area['sourceRef']))
road_texture=base64.b64encode((OUT/'road-asphalt.webp').read_bytes()).decode('ascii')
road_svg=[f'<defs><pattern id="road-asphalt" patternUnits="userSpaceOnUse" width="48" height="48"><image href="data:image/webp;base64,{road_texture}" width="48" height="48" preserveAspectRatio="none"/></pattern></defs>']
from road_geometry import joined_roads, svg_path
road_surface=svg_path(joined_roads(road_paths,candidates,W,H,water_paths+space_paths))
road_svg.append(f'<path d="{road_surface}" fill="url(#road-asphalt)" fill-rule="evenodd"/>')
# Keep markings only on source stroke roads, clipped to the final footprint.
road_svg.append(f'<defs><clipPath id="joined-road-surface"><path d="{road_surface}" clip-rule="evenodd"/></clipPath></defs>')
for p in road_paths:
 if not p.get('strokeWidth'):continue
 width=float(p['strokeWidth']);dash=max(3.2,width*.22);gap=max(2.6,width*.18)
 road_svg.append(f'<path d="{p["path"]}" fill="none" stroke="#e6bb46" stroke-width="{max(0.8,width*.035):.2f}" stroke-dasharray="{dash:.2f} {gap:.2f}" clip-path="url(#joined-road-surface)"/>')
svg_file('roads.svg',''.join(road_svg))
svg_file('parcels.svg',''.join(f'<path d="{p["path"]}" fill="#edf0e5" stroke="#748970" stroke-width=".8" fill-rule="nonzero"/>' for p in candidates if p.get('featureKind') not in ['block','duplicate']))
svg_file('water.svg',''.join(f'<path d="{p["path"]}" transform="{p.get("transform","")}" fill="#a8d6df" stroke="#78b7c6" stroke-width=".6"/>' for p in water_paths))
svg_file('spaces.svg',''.join(f'<path d="{p["path"]}" transform="{p["transform"]}" fill="#d1dfbf" stroke="#9ab182" stroke-width=".8"/>' for p in space_paths))
# Native PDF text plus source curve outlines. Source areas stay in evidence, not labels.
text_svg=''.join(f'<text x="{l["anchor"][0]}" y="{l["anchor"][1]}" text-anchor="middle" dominant-baseline="middle" transform="rotate({l["angle"]} {l["anchor"][0]} {l["anchor"][1]})" font-family="Arial" font-size="7" fill="#43543c">{l["number"]}</text>' for l in text_labels if l['color']==3089539 and len(parcel_tree.query(Point(l['anchor']),predicate='covered_by')))
svg_file('plot-labels.svg',text_svg+''.join(f'<path d="{p["path"]}" fill="#43543c" fill-rule="nonzero"/>' for p in label_paths))
area_svg=''.join(f'<text x="{l["anchor"][0]}" y="{l["anchor"][1]}" text-anchor="middle" dominant-baseline="middle" transform="rotate({l["angle"]} {l["anchor"][0]} {l["anchor"][1]})" font-family="Arial" font-size="{l["size"]}" fill="#9b482d">{html.escape(l["text"])}</text>' for l in area_labels if len(parcel_tree.query(Point(l['anchor']),predicate='covered_by')))
svg_file('area-labels.svg',area_svg+''.join(f'<path d="{p["path"]}" fill="#9b482d" fill-rule="nonzero"/>' for p in area_paths))
# Combined static reference is useful for alignment QA and source audit.
svg_file('clean-map.svg','<rect width="100%" height="100%" fill="#e7ebdf"/>'+''.join((OUT/f).read_text().split('</title>',1)[1].rsplit('</svg>',1)[0] if '</title>' in (OUT/f).read_text() else (OUT/f).read_text().split('>',1)[1].rsplit('</svg>',1)[0] for f in ['roads.svg','spaces.svg','landscaping.svg','water.svg','parcels.svg','plot-labels.svg','area-labels.svg']))
runtime=dict(width=W,height=H,sourceSha256=SHA,coordinateSystem='Full PDF page points, x right, y down; map boundary converts y once',parcels=[{k:v for k,v in p.items() if k not in ['path','numericEvidence']} for p in candidates],landmarks=LANDMARKS,sectors=SECTORS,labels=map_labels,gallery=gallery,compass=dict(northAngle=0,sourceRef='PDF page 1, N/E/S/W compass at 2509,1480'),coverage=completion)
(OUT/'features.json').write_text(json.dumps(runtime,separators=(',',':')))
# Small static catalog enables landmark search before the geometry payload loads.
(ROOT/'src/data/project-places.json').write_text(json.dumps(dict(landmarks=LANDMARKS,sectors=SECTORS),indent=2))
report=dict(sourceFile=SOURCE.name,sourceSha256=SHA,page=1,pageSize=[W,H],method='Original PDF vector paths and original vector clipping paths around neutral road textures. Native text and outlined label paths retained.',counts=dict(parcels=len(candidates),legacyLinked=sum(bool(p['inventoryId']) for p in candidates),unresolvedSector=sum(not p['inventoryId'] for p in candidates),roadFootprints=len(road_paths),roadTextures=len(road_images),waterFeatures=len(water_paths),outlinedLabels=len(label_paths),nativeNumericCandidates=len(text_labels),landmarks=len(LANDMARKS)),excludedDrawingCounts=dict(exclusions),roadTextureEvidence=road_images,roadPaths=road_paths,waterPaths=water_paths,spacePaths=space_paths,parcels=candidates,landmarks=LANDMARKS,sectors=SECTORS,issues=['Sector memberships outside existing reviewed inventory links remain unresolved; no nearest-label assignment.', 'Legacy Sector 5 IDs and bookings are retained; source also labels Sector 6.', 'Dinosaur Park is pictured in the promotional gallery only; no source-located marker added.', 'Source printed numbers beyond 906 are retained; no hardcoded number limit is applied.', 'Existing 43/44 source overlap and duplicate 770 label remain documented in the legacy audit.'])
report['counts'].update(printedParcelAreas=sum(p['printedAreaSqFt'] is not None for p in candidates),outlinedAreaPaths=len(area_paths),areaCandidates=len(area_labels))
report['counts'].update(completion,artworkFootprints=len(artwork))
report['counts'].update(plotParcels=sum(p['featureKind']=='plot' for p in candidates),unlinkedInventory=sum(p['featureKind']=='plot' and not p['inventoryId'] for p in candidates),unresolvedSector=sum(p['featureKind']=='plot' and p['sector'] is None for p in candidates),printedPlotAreas=sum(p['featureKind']=='plot' and p['printedAreaSqFt'] is not None for p in candidates),namedSpaces=sum(p['featureKind']=='space' for p in candidates))
report['issues'][0]='Source-labelled plot groups supply display sectors outside existing inventory; these are not surveyed perimeters.'
report.update(artworkPaths=artwork,gallery=gallery)
(OUT/'extraction-report.json').write_text(json.dumps(report,indent=2))
from extract_roads import extract
extract('project-roads','layout-full.jpg',True)
import shutil
shutil.copyfile(SOURCE,OUT/'source-layout.pdf')
from build_amenity_artwork import build_reviewed_artwork
build_reviewed_artwork()
print(json.dumps(report['counts'],indent=2))
import subprocess,sys
subprocess.run([sys.executable,str(ROOT/'scripts/build_sector_audit.py')],check=True)
