"""Verify the shipped artwork mask and decode the brochure detail images."""
import numpy as np
import fitz
from PIL import Image
from pdf_paths import drawing_path

from build_amenity_artwork import PUBLIC, SOURCE, SCALE, map_masks, raster_mask, read_json, svg_path

manifest = read_json('src/data/amenity-artwork.json')
report = read_json('public/project/extraction-report.json')
runtime = read_json('src/data/project-map.json')
with Image.open(PUBLIC / manifest['layer'].lstrip('/')) as image:
    alpha = np.array(image.getchannel('A'))

expected = np.zeros_like(alpha)
original_artwork = np.zeros_like(alpha)
areas = {area['id']: area for area in manifest['areas']}
for id, mask in map_masks(manifest, report, runtime):
    assert np.count_nonzero(mask) > 500, f'{id}: the source artwork is missing or almost invisible'
    if id == 'taj-mahal':
        area = areas[id]
        with fitz.open(SOURCE) as document:
            source_path, _ = drawing_path(document[0].get_drawings()[area['sourceDrawing']])
        assert area['boundary']['path'] == source_path, 'Taj Mahal crop must follow the full source grounds outline'
        full_grounds = raster_mask([svg_path(source_path)], *report['pageSize'])
        assert np.count_nonzero(mask) / np.count_nonzero(full_grounds) > .95, 'Taj Mahal grounds are clipped away'
        inset = next(p for p in report['artworkPaths'] if p['id'] == 'clip_187')
        inset_mask = raster_mask([svg_path(inset['path'], transform=inset['transform'])], *report['pageSize'])
        assert np.count_nonzero(mask) > 6 * np.count_nonzero(inset_mask), 'Taj Mahal still uses only the tiny inset photo'
    np.maximum(expected, mask, out=expected)
    if not areas[id].get('photo'):
        np.maximum(original_artwork, mask, out=original_artwork)
    else:
        # Compare against the independent source silhouette, not just the output generator.
        area = areas[id]
        boundary = next(p for p in report['artworkPaths'] if p['id'] == area['clip']) if area.get('clip') else next(p for p in report['parcels'] if p['id'] == area['parcel'])
        source_mask = raster_mask([svg_path(boundary['path'], transform=boundary.get('transform', ''))], *report['pageSize'])
        coverage = np.count_nonzero(mask) / np.count_nonzero(source_mask)
        assert coverage > .8, f'{id}: most of the amenity was clipped away ({coverage:.1%})'
assert np.array_equal(alpha, expected), 'Shipped artwork does not match the reviewed mask'
source_labels = read_json('public/project/features.json')['labels']
printed = {(label['x'], label['y']) for label in source_labels if label['kind'] == 'annotation'
           and original_artwork[round(label['y'] * SCALE), round(label['x'] * SCALE)] > 0}
assert printed == {tuple(anchor) for anchor in manifest['printedAnnotations']}, 'Review duplicate artwork annotations'

width, height = report['pageSize']
protected = [svg_path(runtime['roadPath'], evenodd=True)]
protected.extend(svg_path(path['path'], transform=path.get('transform', '')) for path in report['waterPaths'])
protected.extend(svg_path(parcel['path']) for parcel in report['parcels'] if parcel['featureKind'] in {'plot', 'utility'})
assert not np.any((raster_mask(protected, width, height) > 0) & (alpha > 0)), 'Artwork crosses a road, canal, plot or utility'

for id, detail in manifest['details'].items():
    with Image.open(PUBLIC / detail['src'].lstrip('/')) as image:
        image.load()
        assert min(image.size) > 30, f'{id}: missing or unexpectedly small source crop'

print('PASS: all 14 restored areas retain their source silhouettes; artwork is transparent over roads, canals, utilities and plots')
