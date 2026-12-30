"""Check square-foot extraction and the separation of source areas and plot IDs."""
from pathlib import Path
import hashlib
import json
from shapely.geometry import Polygon, Point

root = Path(__file__).resolve().parent.parent
project = json.loads((root / 'public/project/features.json').read_text())
assert project['sourceSha256'] == hashlib.sha256((root / 'sectar 5   map joint new.pdf').read_bytes()).hexdigest()
assert len(project['parcels']) >= 2000
checked = 0
for parcel in project['parcels']:
    assert parcel['areaUnit'] == 'sq ft'
    values = set()
    for area in parcel['areaEvidence']:
        assert area['unit'] == 'sq ft'
        assert area['value'] == float(area['text'].replace(',', ''))
        assert Polygon(parcel['polygon']).buffer(.001).covers(Point(area['anchor']))
        assert 'PDF page 1' in area['sourceRef']
        values.add(area['value'])
    assert parcel['printedAreaSqFt'] == (next(iter(values)) if len(values) == 1 else None)
    if values:
        checked += 1
    if parcel['inventoryId']:
        assert parcel['inventoryId'] == f"5-{parcel['number']}"
assert checked >= 899
assert all((root / 'public/project' / name).stat().st_size > 0 for name in ['plot-labels.svg', 'area-labels.svg'])
print(f'PASS: {checked} parcel area associations, square-foot units, source containment, separate plot identities and original PDF hash')
