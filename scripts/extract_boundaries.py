"""Audit all source geometry and match plot labels without inventing plot shapes.
Requires PyMuPDF. Run from any directory with: python scripts/extract_boundaries.py.
"""
from pathlib import Path
import fitz,json,collections,hashlib,csv
root=Path(__file__).resolve().parent.parent
source=next(root.glob('*.pdf'));page=fitz.open(source)[0]
labels=[]
# Read character boxes so labels in grouped/rotated spans retain their own positions.
for b in page.get_text('rawdict')['blocks']:
 for l in b.get('lines',[]):
  for s in l['spans']:
   if s['font']!='Arial-BoldMT' or s['color']!=3089539:continue
   groups=[];current=[]
   for ch in s['chars']:
    if ch['c'].isspace():
     if current:groups.append(current);current=[]
    else:current.append(ch)
   if current:groups.append(current)
   for chars in groups:
    text=''.join(c['c'] for c in chars)
    if not text.isdigit() or not 1<=int(text)<=906:continue
    r=fitz.Rect(chars[0]['bbox'])
    for ch in chars[1:]:r|=fitz.Rect(ch['bbox'])
    labels.append({'number':int(text),'anchor':[(r.x0+r.x1)/2,(r.y0+r.y1)/2],'text':text,'bbox':list(r),'method':'individual character boxes in source label'})
# These labels are visible as outlines, not PDF text. Anchors are inside the visible plots,
# checked against neighbours 06/07/08 and printed areas matching the workbook.
labels += [dict(number=4,anchor=[1096,1620],text='04',method='visual source review',printedArea=3273),dict(number=5,anchor=[1088,1592],text='05',method='visual source review',printedArea=3864)]
def inside(x,y,points):
 result=False
 for i,a in enumerate(points):
  b=points[(i+1)%len(points)]
  if (a[1]>y)!=(b[1]>y) and x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:result=not result
 return result

def curve(a,b,c,d,t):
 return tuple((1-t)**3*a[k]+3*(1-t)**2*t*b[k]+3*(1-t)*t*t*c[k]+t**3*d[k] for k in [0,1])
polys=[];seen=set();rejected=collections.Counter()
for index,d in enumerate(page.get_drawings()):
 items=d['items']
 if d['type'] not in ['s','fs'] or not 3<=len(items)<=10:continue
 if any(i[0] not in ['l','c'] for i in items):continue
 if any(abs(items[i][-1]-items[(i+1)%len(items)][1])>.2 for i in range(len(items))):continue
 points=[];commands=[]
 for item in items:
  commands.append([item[0]]+[[p.x,p.y] for p in item[1:]])
  if item[0]=='l':points.append((item[1].x,item[1].y))
  else:
   # 32 subdivisions per cubic retain curved boundary fidelity at the display scale.
   points.extend(curve(*item[1:],j/32) for j in range(32))
 # Remove near-coincident source vertices (<0.01 PDF point); original commands stay in evidence.
 cleaned=[]
 for point in points:
  if not cleaned or ((point[0]-cleaned[-1][0])**2+(point[1]-cleaned[-1][1])**2)**.5>=.01:cleaned.append(point)
 if len(cleaned)>2 and ((cleaned[-1][0]-cleaned[0][0])**2+(cleaned[-1][1]-cleaned[0][1])**2)**.5<.01:cleaned.pop()
 points=cleaned
 area=abs(sum(a[0]*points[(i+1)%len(points)][1]-points[(i+1)%len(points)][0]*a[1] for i,a in enumerate(points)))/2
 if not 80<area<15000:continue
 key=tuple(sorted((round(x,1),round(y,1)) for x,y in points))
 if key in seen:continue
 seen.add(key)
 hits=[label for label in labels if inside(*label['anchor'],points)]
 if len(hits)==1:polys.append((hits[0]['number'],area,points,commands,hits[0],index))
 else:rejected['no_label' if not hits else 'multiple_labels']+=1
counts=collections.Counter(l['number'] for l in labels);matched={}
for n,area,points,commands,label,index in sorted(polys,key=lambda x:x[1]):
 if counts[n]==1 and n not in matched:matched[n]=dict(points=points,sourcePath=commands,label=label,drawingIndex=index)
clip=fitz.Rect(0,400,1580,2250);scale=1.6
pix=page.get_pixmap(matrix=fitz.Matrix(scale,scale),clip=clip,alpha=False)
pix.save(root/'public/sector5-interactive.jpg');height=pix.height
result={str(n):dict(polygon=[[round(height-(y-clip.y0)*scale,3),round((x-clip.x0)*scale,3)] for x,y in v['points']],provenance='Source PDF page 1, drawing '+str(v['drawingIndex']),review='source-matched',label=v['label'],sourcePath=v['sourcePath']) for n,v in matched.items()}
(root/'src/data/boundaries.json').write_text(json.dumps(result,indent=2))
metadata=dict(width=pix.width,height=height,cropPdfPoints=list(clip),scale=scale,labelCount=len(labels),matchedOutlines=len(result),sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),qualityNotes=['Duplicate source label 770 omitted from mapping.', 'Context plots 43/44 retain an approximately 2.13% overlap in their printed source outlines; no inventory plots affected.'],coordinateSystem='Leaflet CRS.Simple: [height - (pdfY - cropY) * scale, (pdfX - cropX) * scale]',note='Source-matched outlines, not a survey certification. Original line and curve commands retained.')
(root/'public/sector5-map-metadata.json').write_text(json.dumps(metadata,indent=2))
(root/'src/data/map-config.json').write_text(json.dumps(dict(width=pix.width,height=height,image='/sector5-interactive.jpg',cropPdfPoints=list(clip),scale=scale),indent=2))
seed=json.loads((root/'src/data/inventory.json').read_text());sector=[p for p in seed if p['sector']==5]
report=[]
for p in sector:
 b=result.get(str(p['number']));issue=[]
 if not b:issue.append('No unique source boundary linked')
 if p['area'] is None:issue.append('Individual area is unverified; spreadsheet formula must not be used')
 report.append(dict(plotId=p['id'],plotNumber=p['number'],mapping='source-matched' if b else 'unresolved',source=b['provenance'] if b else None,labelMethod=b['label']['method'] if b else None,inventoryArea=p['area'],issues=issue))
(root/'public/sector5-reconciliation.json').write_text(json.dumps(report,indent=2))
with (root/'public/sector5-reconciliation.csv').open('w',newline='',encoding='utf-8') as f:
 writer=csv.writer(f);writer.writerow(['Plot ID','Mapping','Area sq ft','Source','Issues'])
 for r in report:writer.writerow([r['plotId'],r['mapping'],r['inventoryArea'],r['source'],'; '.join(r['issues'])])
print('Source matched outlines:',len(result),'Inventory matched:',sum(r['mapping']=='source-matched' for r in report),'Unresolved:',[r['plotId'] for r in report if r['mapping']=='unresolved'])
print('Ambiguous source labels excluded:',[n for n,c in counts.items() if c>1])
