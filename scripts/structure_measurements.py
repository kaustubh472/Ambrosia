"""Structure the clearest measurement scans as unapproved evidence, preserving OCR text."""
from pathlib import Path
import json,re
root=Path(__file__).resolve().parent.parent
ocr=json.loads((root/'public/measurement-ocr.json').read_text(encoding='utf-8-sig'))
rows=[]
for document in ocr['documents']:
 if 'SCAN_20261115_152145618-page-' not in document['image']:continue
 second='page-2' in document['image'];slope=.043 if second else .02
 words=[w for l in document['lines'] for w in l['words']]
 anchors=sorted([w for w in words if w['x']<290 and re.fullmatch(r'\d+',w['text'])],key=lambda w:w['y'])
 groups=[]
 for w in anchors:
  if groups and abs(groups[-1][0]['y']-w['y'])<15:groups[-1].append(w)
  else:groups.append([w])
 # Numeric area columns have one entry per source row on these two scans.
 # Only use ordered correspondence when counts match exactly, avoiding silent shifts.
 sqm_words=sorted([w for w in words if 735<=w['x']<875 and re.fullmatch(r'\d+[.,]\d+',w['text'])],key=lambda w:w['y'])
 sqft_words=sorted([w for w in words if w['x']>=875 and re.fullmatch(r'[\d,]+\.\d+',w['text'])],key=lambda w:w['y'])
 for row_index,group in enumerate(groups):
  y=group[0]['y'];line=[w for w in words if abs((w['y']-slope*(w['x']-145))-y)<19]
  columns=[[],[],[],[]]
  for w in line:
   idx=0 if w['x']<290 else 1 if w['x']<735 else 2 if w['x']<(900 if second else 875) else 3
   columns[idx].append(w)
  text=[' '.join(w['text'] for w in sorted(c,key=lambda w:w['x'])) for c in columns]
  text[2]=sqm_words[row_index]['text'] if len(sqm_words)==len(groups) else ''
  text[3]=sqft_words[row_index]['text'] if len(sqft_words)==len(groups) else ''
  numbers=[int(v) for v in re.findall(r'\d+',text[0])]
  if not numbers:continue
  plots=list(range(numbers[0],numbers[-1]+1)) if 'TO' in text[0].upper() else numbers
  def number(t,decimal_comma=False):
   try:return float(t.replace(',','.') if decimal_comma and '.' not in t else t.replace(',',''))
   except ValueError:return None
  rows.append(dict(sectorCandidate=3,sectorBasis='Handwritten S-3 header on scan page 1; second page is continuation',sourceImage=document['image'],plotRangeText=text[0],plotNumbers=plots,dimensionExpressionMeters=text[1],areaSquareMeters=number(text[2],True),areaSquareFeet=number(text[3]),rawColumns=text,review='pending source and sector confirmation',approved=False))
seed=json.loads((root/'src/data/inventory.json').read_text());comparisons=[]
for p in seed:
 if p['sector']!=3:continue
 matches=[r for r in rows if p['number'] in r['plotNumbers']]
 for r in matches:
  area=r['areaSquareFeet']
  comparisons.append(dict(plotId=p['id'],workbookArea=p['area'],scanAreaDraft=area,difference=round(area-p['area'],2) if area is not None else None,sourceImage=r['sourceImage'],review='pending; no inventory changes applied'))
(root/'public/measurement-drafts.json').write_text(json.dumps(dict(policy='OCR evidence only. Dimensional formulas are not individual side measurements. No inferred direction or frontage.',rows=rows,inventoryComparisons=comparisons),indent=2))
print('Structured',len(rows),'source rows;',len(set(n for r in rows for n in r['plotNumbers'])),'plot numbers;',len(comparisons),'workbook comparisons')
