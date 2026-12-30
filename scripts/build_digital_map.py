"""Render a clean digital map from source geometry; keep the brochure as a reference."""
from pathlib import Path
import fitz,json,math,re,html
from road_labels import normalize_road_label
root=Path(__file__).resolve().parent.parent
b=json.loads((root/'src/data/boundaries.json').read_text());m=json.loads((root/'src/data/map-config.json').read_text())
if b and 'label' not in next(iter(b.values())):b=json.loads((root/'public/source-boundary-evidence.json').read_text())
w,h=m['width'],m['height'];scale=m['scale'];ox,oy=m['cropPdfPoints'][:2]
page=fitz.open(next(root.glob('*.pdf')))[0]
parts=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><title>Sector 5 source-derived digital plot layout</title><desc>Source-matched parcel geometry and road labels. Uncoloured contextual parcels have unknown availability. Not a survey certification.</desc><rect width="100%" height="100%" fill="#e0e6dc"/>']
roads_file=root/'public/sector5-roads.json'
if roads_file.exists():
 roads=json.loads(roads_file.read_text());parts.append(f'<path d="{roads["path"]}" fill="#b6c3b0" stroke="#a8b7a0" stroke-width="1" fill-rule="evenodd"/>')
for n,p in b.items():
 points=' '.join(f'{x},{h-y}' for y,x in p['polygon'])
 parts.append(f'<polygon points="{points}" fill="#f7f8ef" stroke="#9aab91" stroke-width="1.5" stroke-linejoin="round"/>')
road_labels=[]
for block in page.get_text('dict')['blocks']:
 for line in block.get('lines',[]):
  for span in line['spans']:
   source_text=span['text'].strip();t=normalize_road_label(source_text);r=fitz.Rect(span['bbox']);cx=(r.x0+r.x1)/2;cy=(r.y0+r.y1)/2
   if 'ROAD' not in source_text.upper() or not (ox<=cx<=ox+w/scale and oy<=cy<=oy+h/scale):continue
   x=(cx-ox)*scale;y=(cy-oy)*scale;angle=math.degrees(math.atan2(line['dir'][1],line['dir'][0]))
   road_labels.append(dict(text=t,sourceText=source_text,anchor=[x,y],angle=angle))
   parts.append(f'<text x="{x:.2f}" y="{y:.2f}" transform="rotate({angle:.3f} {x:.2f} {y:.2f})" font-family="Arial,sans-serif" font-size="13" font-weight="600" letter-spacing="1" fill="#7b8b72" text-anchor="middle" dominant-baseline="middle">{html.escape(t)}</text>')
for n,p in b.items():
 x,y=p['label']['anchor'];x=(x-ox)*scale;y=(y-oy)*scale
 parts.append(f'<text x="{x:.2f}" y="{y:.2f}" font-family="Arial,sans-serif" font-size="13" font-weight="600" fill="#3f5940" text-anchor="middle" dominant-baseline="middle">{n}</text>')
parts.append('</svg>');(root/'public/sector5-digital.svg').write_text(''.join(parts))
(root/'public/road-label-evidence.json').write_text(json.dumps(road_labels,indent=2))
# Keep the complete source paths outside the browser bundle; retain runtime provenance.
(root/'public/source-boundary-evidence.json').write_text(json.dumps(b,indent=2))
compact={n:{k:v for k,v in p.items() if k in ['polygon','provenance','review']} for n,p in b.items()}
(root/'src/data/boundaries.json').write_text(json.dumps(compact,separators=(',',':')))
m['image']='/sector5-digital.svg';(root/'src/data/map-config.json').write_text(json.dumps(m,indent=2))
print('Digital map:',len(b),'source-derived parcels,',len(road_labels),'road labels')

# Project-wide road overview retains source road locations across all sectors.
project_file=root/'public/project-roads.json'
if project_file.exists():
 project=json.loads(project_file.read_text());pw,ph=project['width'],project['height']
 elements=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{pw}" height="{ph}" viewBox="0 0 {pw} {ph}"><title>Project-wide source-derived roads</title><rect width="100%" height="100%" fill="#e6eddd"/>',f'<path d="{project["path"]}" fill="#aebda7" fill-rule="evenodd"/>']
 for n,p in b.items():
  points=' '.join(f'{x/scale+ox:.3f},{(h-y)/scale+oy:.3f}' for y,x in p['polygon'])
  elements.append(f'<polygon points="{points}" fill="#f9faef" stroke="#a1af96" stroke-width=".8"/>')
 for block in page.get_text('dict')['blocks']:
  for line in block.get('lines',[]):
   for span in line['spans']:
    source_text=span['text'].strip();t=normalize_road_label(source_text) if 'ROAD' in source_text.upper() else source_text;r=fitz.Rect(span['bbox']);cx=(r.x0+r.x1)/2;cy=(r.y0+r.y1)/2
    if 'SECTOR-' not in t and 'ROAD' not in t:continue
    angle=math.degrees(math.atan2(line['dir'][1],line['dir'][0]));size=14 if 'SECTOR-' in t else 7
    elements.append(f'<text x="{cx:.2f}" y="{cy:.2f}" data-source-text="{html.escape(source_text, quote=True)}" transform="rotate({angle:.2f} {cx:.2f} {cy:.2f})" font-family="Arial,sans-serif" font-size="{size}" fill="#5b7350" text-anchor="middle">{html.escape(t)}</text>')
 elements.append('</svg>');(root/'public/project-digital.svg').write_text(''.join(elements))

# Shared runtime layers use the same full-page PDF coordinates as project roads.
if project_file.exists():
 import xml.etree.ElementTree as ET
 runtime_labels=[]
 for text in ET.parse(root/'public/project-digital.svg').getroot().findall('{http://www.w3.org/2000/svg}text'):
  value=text.text or ''
  rotation=re.search(r'rotate\(([-\d.]+)',text.attrib.get('transform','rotate(0'))
  runtime_labels.append(dict(text=value,sourceText=text.attrib.get('data-source-text',value),x=float(text.attrib['x']),y=float(text.attrib['y']),angle=float(rotation.group(1)),kind='sector' if 'SECTOR' in value else 'road',needsReview='VERIFY' in value))
 reviews=json.loads((root/'src/data/road-label-reviews.json').read_text())
 import hashlib
 assert reviews['sourceSha256']==hashlib.sha256((root/'sectar 5   map joint new.pdf').read_bytes()).hexdigest()
 runtime_labels.extend(reviews['labels'])
 (root/'src/data/project-map.json').write_text(json.dumps(dict(width=project['width'],height=project['height'],roadPath=project['path'],labels=runtime_labels),separators=(',',':')))
