"""Join source PDF road footprints in PDF points, then cut exact parcel holes.

Raster thresholding loses the road under source text, lane markings and plot
outline strokes. Keep those details out of the surface geometry altogether.
"""
import fitz
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree
from pdf_paths import drawing_path

# Half of the largest ordinary source plot outline (1.256 PDF points). This
# covers the ink at road/plot edges without changing source-relative road widths.
EDGE_INK = .65
SMOOTHING = .25
EXCLUDED_KINDS = {'plot', 'space', 'utility'}


def polygons(geometry):
    if geometry.geom_type == 'Polygon':
        yield geometry
    elif hasattr(geometry, 'geoms'):
        for part in geometry.geoms:
            yield from polygons(part)


def source_footprints(roads, width, height):
    """Use MuPDF to apply SVG transforms; retain nonzero compound-path holes."""
    footprints = []
    for road in roads:
        stroke = road.get('strokeWidth')
        style = (f'fill="none" stroke="black" stroke-width="{stroke}"'
                 if stroke else 'fill="black"')
        markup = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}">'
                  f'<path d="{road["path"]}" transform="{road.get("transform", "")}" {style}/></svg>')
        with fitz.open('svg', markup.encode()) as svg:
            with fitz.open('pdf', svg.convert_to_pdf()) as pdf:
                drawings = pdf[0].get_drawings()
        parts = []
        for drawing in drawings:
            # Preserve narrow slivers beside overlapping source outlines.
            _, rings = drawing_path(drawing, tolerance=0)
            if stroke:
                parts.extend(LineString(ring).buffer(float(stroke) / 2)
                             for ring in rings if len(ring) > 1)
                continue
            ring_shapes, signs = [], []
            for ring in rings:
                if len(ring) < 4:
                    continue
                if ring[-1] != ring[0]:
                    ring = [*ring, ring[0]]
                shape = Polygon(ring).buffer(0)
                if shape.is_empty:
                    continue
                ring_shapes.append(shape)
                signs.append(1 if sum(a[0]*b[1]-b[0]*a[1]
                                      for a, b in zip(ring, ring[1:])) > 0 else -1)
            tree = STRtree(ring_shapes)
            for face in polygonize(unary_union([g.boundary for g in ring_shapes])):
                if sum(signs[int(i)] for i in tree.query(face.representative_point(),
                                                       predicate='covered_by')):
                    parts.append(face)
        footprints.append(unary_union(parts))
    return unary_union(footprints)


def parcel_exclusions(parcels):
    return unary_union([Polygon(p['polygon']).buffer(0) for p in parcels
                        if p.get('featureKind') in EXCLUDED_KINDS])


def joined_roads(roads, parcels, width, height, foreground=()):
    source = source_footprints(roads, width, height)
    # Union precedes smoothing: overlapping footprints cannot cancel each other
    # under evenodd fill, and junctions have no independently rounded end caps.
    joined = source.buffer(EDGE_INK)
    joined = joined.buffer(SMOOTHING).buffer(-SMOOTHING)
    # Never simplify/round the result: that would pull the surface back from a
    # straight plot edge again, or push a curved edge into a bookable plot.
    exclusions = parcel_exclusions(parcels)
    if foreground:
        exclusions = exclusions.union(source_footprints(foreground, width, height))
    return joined.difference(exclusions)


def svg_path(geometry):
    def ring_path(ring):
        return 'M' + ' L'.join(f'{x:.5f},{y:.5f}' for x, y in ring.coords[:-1]) + ' Z'
    return ' '.join(ring_path(ring) for p in polygons(geometry)
                    for ring in [p.exterior, *p.interiors])
