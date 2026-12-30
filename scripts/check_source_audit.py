"""Regression checks for source audit outputs. Optional Shapely adds topology checks."""
from pathlib import Path
import json,math,xml.etree.ElementTree as ET
root=Path(__file__).resolve().parent.parent
read=lambda p:json.loads((root/p).read_text(encoding='utf-8-sig'))
b=read('src/data/boundaries.json');e=read('public/source-boundary-evidence.json');audit=read('public/sector5-reconciliation.json');config=read('src/data/map-config.json')
assert len(audit)==315 and len(set(r['plotId'] for r in audit))==315
assert all(r['mapping']=='source-matched' and r['source'] for r in audit)
assert next(r for r in audit if r['plotId']=='5-906')['inventoryArea'] is None
for n,p in b.items():
 assert len(p['polygon'])>=3
 assert all(math.isfinite(x) and math.isfinite(y) and 0<=x<=config['width'] and 0<=y<=config['height'] for y,x in p['polygon']),n
assert e['4']['label']['method']=='visual source review' and e['5']['label']['printedArea']==3864
assert any(c[0]=='c' for c in e['889']['sourcePath'])
assert len(b['889']['polygon'])>20
assert all(str(n) in b for n in [364,365,366,376,377,378,579,746])
try:
 from shapely.geometry import Polygon,Point
 polygons={n:Polygon([(x,y) for y,x in p['polygon']]) for n,p in b.items()}
 for n,p in polygons.items():
  assert p.is_valid and p.area>0,('invalid',n)
  x,y=e[n]['label']['anchor'];x=(x-config['cropPdfPoints'][0])*config['scale'];y=config['height']-(y-config['cropPdfPoints'][1])*config['scale']
  assert p.covers(Point(x,y)),('label outside',n)
 # Source edges can be separated by tiny drawing tolerances; reject substantive overlaps.
 numbers=list(polygons)
 for i,n in enumerate(numbers):
  for other in numbers[i+1:]:
   a,c=polygons[n],polygons[other]
   if a.intersects(c):
    ratio=a.intersection(c).area/min(a.area,c.area)
    if set([n,other])==set(['43','44']):assert ratio<.023,('source overlap changed',n,other)
    else:assert ratio<.02,('overlap',n,other)
 print('PASS: polygon topology, label containment, source overlaps checked (43/44 retained as a documented source discrepancy)')
except ImportError:print('Shapely unavailable: topology checks skipped')
manifest=read('public/source-manifest.json');ocr=read('public/measurement-ocr.json');drafts=read('public/measurement-drafts.json')
assert len(manifest)==11 and sum(len(d['previews']) for d in manifest)==12
assert len(ocr['documents'])==11 and all(d['verified'] is False for d in ocr['documents'])
assert len(drafts['rows'])==65 and len(set(n for r in drafts['rows'] for n in r['plotNumbers']))==133
assert all(not r['approved'] for r in drafts['rows'])
assert len(drafts['inventoryComparisons'])==7 and all(c['scanAreaDraft'] is not None for c in drafts['inventoryComparisons'])
for d in manifest:
 for preview in d['previews']:assert (root/'public'/preview.lstrip('/')).exists()
svg=ET.parse(root/'public/sector5-digital.svg')
assert len(svg.findall('.//{http://www.w3.org/2000/svg}polygon'))==901
assert not svg.findall('.//{http://www.w3.org/2000/svg}image'),'Digital background must not embed the brochure'
print('PASS: 315 reconciled inventory plots, curved/grouped labels, 901 digital parcels, 11 source documents, unapproved measurement evidence')
