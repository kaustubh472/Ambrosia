"""Check source coverage, plot-edge contact and genuine road endings map-wide."""
from pathlib import Path
import json
import xml.etree.ElementTree as ET
from shapely.geometry import Point
from road_geometry import (EDGE_INK, SMOOTHING, parcel_exclusions,
                           source_footprints)

root = Path(__file__).resolve().parent.parent
project = json.loads((root/'public/project/features.json').read_text())
report = json.loads((root/'public/project/extraction-report.json').read_text())
roads = json.loads((root/'public/project-roads.json').read_text())
runtime = json.loads((root/'src/data/project-map.json').read_text())
assert roads['sourceSha256'] == project['sourceSha256'] == report['sourceSha256']
assert roads['path'] == runtime['roadPath']
static = ET.parse(root/'public/project/roads.svg').getroot()
assert static.find('{http://www.w3.org/2000/svg}path').get('d') == roads['path'], 'Static and interactive roads differ'
assert (roads['width'], roads['height']) == (project['width'], project['height'])
source = source_footprints(report['roadPaths'], project['width'], project['height'])
surface = source_footprints([dict(path=roads['path'])], project['width'], project['height'])
excluded = parcel_exclusions(project['parcels'])
foreground = source_footprints(report['waterPaths']+report['spacePaths'], project['width'], project['height'])
excluded = excluded.union(foreground)
assert surface.is_valid
# MuPDF decodes SVG positions as float32. Allow a thousandth of a PDF point
# for that independent rendering round trip, far below one screen pixel.
precision = .001
assert surface.buffer(-precision).intersection(excluded).area < .001, 'Road covers a plot or amenity'
assert source.difference(excluded).difference(surface.buffer(precision)).area < .02, 'Lost source road or clipped junction'
assert surface.difference(source.buffer(EDGE_INK+SMOOTHING+precision)).area < .02, 'Invented connection or widened source road'
# The source ink separates plot and road fills. Every exposed plot edge within
# that ink distance must now touch the surface, across all five plot sectors.
contacts = {}
for parcel in project['parcels']:
    sector = parcel.get('sector')
    if parcel.get('featureKind') != 'plot' or sector is None:
        continue
    coords = parcel['polygon']
    for a, b in zip(coords, coords[1:]+coords[:1]):
        mid = Point((a[0]+b[0])/2, (a[1]+b[1])/2)
        if source.distance(mid) >= EDGE_INK-.02 or excluded.boundary.distance(mid) > .0001:
            continue
        # Back-to-back plots can differ by subpixel source rounding. Such a
        # zero-width slit has no exposed road-facing side and is not a frontage.
        if mid.buffer(.01).difference(excluded).area < .00005:
            continue
        assert surface.distance(mid) < precision, f'Green seam at {parcel["id"]}'
        contacts[sector] = contacts.get(sector, 0)+1
assert set(contacts) == {1, 2, 3, 4, 5}
assert contacts[5] > 1000, 'Sector 5 tiled road footprint was omitted'
# Source junction between Sector 3 plots 82/81: keep its full cross section,
# while the open land beyond the end remains outside the road footprint.
assert surface.covers(Point(2205, 1380))
assert not surface.covers(Point(2240, 1380))
print(f'PASS: source road coverage, exact parcel exclusions, genuine endings and {sum(contacts.values())} road/plot edge contacts across sectors {contacts}')
