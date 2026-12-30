"""All-sector audit: inventory is available before mapping for sectors 1-4."""
from pathlib import Path
import json,csv
root=Path(__file__).resolve().parent.parent
seed=json.loads((root/'src/data/inventory.json').read_text())
mapped={r['plotId']:r for r in json.loads((root/'public/sector5-reconciliation.json').read_text())}
project_file=root/'public/project/features.json'
source_matches={p['inventoryMatchId']:p for p in json.loads(project_file.read_text())['parcels'] if p.get('inventoryMatchId')} if project_file.exists() else {}
reviewed=json.loads((root/'src/data/measurements-reviewed.json').read_text())
rows=[]
for p in seed:
 r=dict(mapped.get(p['id'],dict(plotId=p['id'],plotNumber=p['number'],mapping='pending',source=None,labelMethod=None,inventoryArea=p['area'],issues=['Sector map preparation pending'])))
 if p['id'] in source_matches:
  source=source_matches[p['id']]
  r.update(mapping='source-matched',source=source['sourceRef'],labelMethod=source.get('numberMethod','Visual source review using printed area and neighbouring labels'),issues=[])
 measurement=next((m for m in reviewed if m['sector']==p['sector'] and p['number'] in m['plotNumbers']),None)
 r.update(sector=p['sector'],measurementReview='source-checked' if measurement else 'not linked',measurementSource=measurement['sourceImage'] if measurement else None)
 rows.append(r)
(root/'public/inventory-reconciliation.json').write_text(json.dumps(rows,indent=2))
with (root/'public/inventory-reconciliation.csv').open('w',newline='',encoding='utf-8') as f:
 writer=csv.writer(f);writer.writerow(['Plot ID','Sector','Mapping','Inventory area sq ft','Measurement review','Measurement source','Issues'])
 for r in rows:writer.writerow([r['plotId'],r['sector'],r['mapping'],r['inventoryArea'],r['measurementReview'],r['measurementSource'],'; '.join(r['issues'])])
sectors=[dict(id=i,name='Sector '+str(i),sourceCount=sum(p['sector']==i for p in seed),mapReady=all(r['mapping']=='source-matched' for r in rows if r['sector']==i)) for i in range(1,6)]
(root/'public/sectors.json').write_text(json.dumps(sectors,indent=2))
print('Audited',len(rows),'inventory records across',len(sectors),'sectors;',sum(r['measurementReview']=='source-checked' for r in rows),'available-list plots have checked measurements')
