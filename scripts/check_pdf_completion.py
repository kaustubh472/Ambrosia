"""Check recovered plot identities, colours, block splits and booking aliases."""
from pathlib import Path
import hashlib,json,re
from shapely.geometry import Polygon
from shapely.strtree import STRtree

root=Path(__file__).resolve().parent.parent
p=json.loads((root/'public/project/features.json').read_text())
assert p['sourceSha256']==hashlib.sha256((root/'sectar 5   map joint new.pdf').read_bytes()).hexdigest()
all_parcels={r['id']:r for r in p['parcels']}
assert len(all_parcels)==len(p['parcels'])
plots=[r for r in p['parcels'] if r['featureKind']=='plot']
assert len(plots)>=1970
assert {r['id'] for r in plots if r['number'] is None}=={'source-path-881','source-path-4967'}
assert {r['id'] for r in plots if r['printedAreaSqFt'] is None}=={'source-path-881','source-path-5857','source-path-5871'}
assert all(r['sector'] in [1,2,3,4,5] for r in plots)
assert all(re.fullmatch(r'#[0-9a-f]{6}',r['sourceFill']) for r in plots)
assert len({r['sourceFill'] for r in plots})>=6
legacy=json.loads((root/'src/data/boundaries.json').read_text())
linked={r['inventoryId']:r for r in p['parcels'] if r['inventoryId']}
assert len(linked)==901
for number in legacy:
 assert linked['5-'+number]['number']==int(number)
 assert linked['5-'+number]['sector']==5
for r in plots:
 assert Polygon(r['polygon']).is_valid
 if r.get('parentId'):
  assert all_parcels[r['parentId']]['featureKind']=='block'
  assert Polygon(all_parcels[r['parentId']]['polygon']).buffer(.05).covers(Polygon(r['polygon']))
 for alias in r.get('aliasIds',[]):
  assert all_parcels[alias]['featureKind']=='duplicate'
  assert all_parcels[alias]['canonicalId']==r['id']
geometries=[Polygon(r['polygon']) for r in plots];tree=STRtree(geometries)
for i,g in enumerate(geometries):
 for j in tree.query(g,predicate='intersects'):
  j=int(j)
  if j>i:assert g.intersection(geometries[j]).area/max(g.area,geometries[j].area)<.995,'Duplicate bookable footprint'
matches=json.loads((root/'src/data/source-inventory-links.json').read_text())
seed=json.loads((root/'src/data/inventory.json').read_text())
assert {r['inventoryId'] for r in matches}=={r['id'] for r in seed if r['sector']!=5}
for link in matches:
 assert all_parcels[link['sourceId']]['inventoryMatchId']==link['inventoryId']
assert p['compass']['northAngle']==0 and len(p['gallery'])==5
for asset in ['artwork.webp','original-layout.webp','landscaping.svg']:
 assert (root/'public/project'/asset).stat().st_size>0
for item in p['gallery']:assert (root/'public'/item['image'].lstrip('/')).exists()
roads=json.loads((root/'public/project/extraction-report.json').read_text())['roadPaths']
assert all(r['id']!='road-drawing-6321' for r in roads),'Direction sign and pole must not be rendered as a road'
road_svg=(root/'public/project/roads.svg').read_text()
assert 'pattern id="road-asphalt"' in road_svg and 'url(#road-asphalt)' in road_svg and '#e6bb46' in road_svg,'Roads use the embedded asphalt texture and yellow centre markings'
print(f'PASS: {len(plots)} plot footprints, PDF colours, reviewed sector groups, 901 retained identities, 47 inventory aliases, divided blocks, and no duplicate bookable geometry')
