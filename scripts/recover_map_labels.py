"""Reconcile two independent-size Windows OCR passes on isolated PDF outlines."""
from pathlib import Path
import json,re,collections

root=Path(__file__).resolve().parent.parent
directory=root/'.cache/map-ocr'
manifest=json.loads((directory/'manifest.json').read_text())
ocr=json.loads((directory/'ocr.json').read_text(encoding='utf-8-sig'))
documents={Path(d['image']).name:d for d in ocr['documents']}
accepted=[];pending=[]
reviews=json.loads((root/'src/data/pdf-label-reviews.json').read_text())
assert reviews['sourceSha256']==manifest['sourceSha256']
for record in manifest['records']:
 key=str(record['drawingIndex'])
 if key in reviews['utilities']:continue
 if key in reviews['labels']:
  text=reviews['labels'][key]
  accepted.append({k:v for k,v in record.items() if k!='tiles'}|dict(text=text,value=int(text),method=reviews['method'],review='source-checked'))
  continue
 readings=[]
 for variant,tile in record['tiles'].items():
  words=[]
  for line in documents[tile['sheet']]['lines']:
   for word in line['words']:
    cx=word['x']+word['width']/2;cy=word['y']+word['height']/2
    if tile['x']<=cx<tile['x']+tile['width'] and tile['y']<=cy<tile['y']+tile['height']:words.append(word)
  text=''.join(w['text'] for w in sorted(words,key=lambda w:w['x'])).strip()
  readings.append(text)
 if len(set(readings))==1 and re.fullmatch(r'\d[\d,]*',readings[0]):
  text=readings[0];value=int(text.replace(',',''))
  if value>0:accepted.append({k:v for k,v in record.items() if k!='tiles'}|dict(text=text,value=value,method='isolated PDF vector outline; Windows OCR agreement at two render sizes',review='two-render-agreement'))
  else:pending.append(record|dict(readings=readings))
 else:pending.append(record|dict(readings=readings))
result=dict(sourceSha256=manifest['sourceSha256'],accepted=accepted,pending=pending)
(root/'public/project/recovered-labels.json').write_text(json.dumps(result,indent=2))
print('Accepted',dict(collections.Counter(r['kind'] for r in accepted)),'pending',len(pending))
print('Pending:',[(r['drawingIndex'],r['readings']) for r in pending])
