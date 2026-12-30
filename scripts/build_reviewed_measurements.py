"""Source-checked transcription of the two S-3 scans (not survey certification)."""
from pathlib import Path
import json,hashlib
root=Path(__file__).resolve().parent.parent
# Each tuple preserves the scan's numeric expression; A,B,C means (A+B)/2*C.
page1=[
('1',[6.55,11.60,23.25]),('2',[16.70,17.30,12]),('3',[17.30,17.90,12]),('4',[17.90,18.45,11.20]),('5',[18.45,19,11]),('6',[19,19.55,11]),('7',[19.55,20.10,10.50]),('8',[20.10,20.60,10.50]),('9',[20.60,21.10,10]),('10',[21.10,21.65,11]),('11',[11,12]),('12 TO 17',[7,12]),('18 & 19',[10.50,12]),('20 TO 24',[6.60,12]),('25',[8.30,13.20,12]),('26',[7.60,12.55,12.20]),('27 TO 32',[7,12.20]),('33 & 34',[10.50,12.20]),('35 TO 40',[7,12.20]),('41 & 42',[11.25,12.20]),('43 TO 48',[7,12.20]),('49 & 50',[10.50,12.20]),('51 TO 56',[7,12.20]),('57',[12.55,17.45,12.20]),('58',[10,12.55]),('59 TO 68',[6.90,12.55]),('69',[11.35,12.55]),('70',[17.35,17.40,11]),('71',[17.40,17.45,8]),('72',[17.45,17.60,8]),('73',[17.60,17.75,8])]
page2=[('74',[17.75,17.90,8]),('75',[17.90,18.05,8]),('76',[18.05,18.20,8]),('77',[18.20,18.35,8]),('78',[18.35,18.50,8]),('79',[18.50,18.65,8]),('80',[18.65,18.80,8]),('81',[5.30,10.25,22.40]),('82',[16.10,19.25,10]),('83',[19.25,22.15,9]),('84',[22.15,25.30,10]),('85',[25.30,28.80,11]),('86',[5.80,10.85,16]),('87 & 88',[7,16]),('89',[9,16]),('90',[10,17]),('91 TO 94',[9,17]),('95 & 96',[10,17]),('97 TO 100',[9,17]),('101',[10,17]),('102',[10,18]),('103 TO 106',[9,18]),('107',[10,18]),('108',[10,20]),('109 TO 112',[9,20]),('113',[10,20]),('114',[11,12]),('115 TO 120',[7,12]),('121 & 122',[10,12]),('123 TO 129',[6.50,12]),('130',[8.20,12,12]),('131',[8.70,13.40,24.45]),('132',[18,19,11.50]),('133',[19,20,11])]
drafts=json.loads((root/'public/measurement-drafts.json').read_text())['rows']
records=[]
for page,rows in [(1,page1),(2,page2)]:
 image=f'/source-review/SCAN_20261115_152145618-page-{page}.jpg'
 for range_text,values in rows:
  numbers=list(range(int(range_text.split(' TO ')[0]),int(range_text.split(' TO ')[1])+1)) if ' TO ' in range_text else [int(x) for x in range_text.split(' & ')]
  draft=next(r for r in drafts if r['sourceImage']==image and r['plotNumbers']==numbers)
  if len(values)==3:expression=f'({values[0]:.2f} + {values[1]:.2f}) / 2 x {values[2]:.2f}'
  else:expression=f'{values[0]:.2f} x {values[1]:.2f}'
  calculated=(values[0]+values[1])/2*values[2] if len(values)==3 else values[0]*values[1]
  formula_difference=round(calculated-draft['areaSquareMeters'],5) if draft['areaSquareMeters'] is not None else None
  records.append(dict(calculatedAreaSqM=round(calculated,5),formulaAreaDifferenceSqM=formula_difference,formulaNeedsReview=formula_difference is not None and abs(formula_difference)>.011,sector=3,plotNumbers=numbers,rangeText=range_text,unit='m',terms=values,formulaKind='average-times' if len(values)==3 else 'product',expression=expression,printedAreaSqM=draft['areaSquareMeters'],printedAreaSqFt=draft['areaSquareFeet'],sourceImage=image,sourcePage=page,sourceSha256=hashlib.sha256((root/'public'/image.lstrip('/')).read_bytes()).hexdigest(),review='source-checked',reviewBasis='Visually transcribed from handwritten S-3 scan and its continuation; source wording and numbers checked. Not a survey certification.',sourceHeader='Dimensions in Meter (3.28 for Feet)'))
(root/'src/data/measurements-reviewed.json').write_text(json.dumps(records,indent=2))
(root/'public/measurements-reviewed.json').write_text(json.dumps(records,indent=2))
print('Source-checked',len(records),'rows covering',sum(len(r['plotNumbers']) for r in records),'S-3 plot numbers. No inventory area changed.')
