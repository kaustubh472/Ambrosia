"""Render reviewed artwork in its original PDF position on a transparent map layer."""
import hashlib
import html
import json
from pathlib import Path

import cv2
import fitz
import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'
SOURCE = PUBLIC / 'project/source-layout.pdf'
SCALE = 1.4


def read_json(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def svg_path(path, *, transform='', evenodd=False):
    rule = 'evenodd' if evenodd else 'nonzero'
    return (f'<path d="{html.escape(path, quote=True)}" transform="{html.escape(transform, quote=True)}" '
            f'fill="white" fill-rule="{rule}"/>')


def raster_mask(paths, width, height):
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}">'
           + ''.join(paths) + '</svg>')
    with fitz.open('svg', svg.encode()) as document:
        pixmap = document[0].get_pixmap(matrix=fitz.Matrix(SCALE, SCALE), alpha=True)
    return np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(pixmap.height, pixmap.width, 4)[:, :, 3]


def map_masks(config, report, runtime):
    width, height = report['pageSize']
    if [runtime['width'], runtime['height']] != [width, height]:
        raise ValueError('Source and runtime map coordinate systems differ')
    paths = [svg_path(runtime['roadPath'], evenodd=True)]
    paths.extend(svg_path(p['path'], transform=p.get('transform', '')) for p in report['waterPaths'])
    paths.extend(svg_path(p['path']) for p in report['parcels']
                 if p['featureKind'] in {'plot', 'block', 'duplicate', 'utility'})
    # Clear a pixel around protected edges to keep rendering interpolation off the boundaries.
    protected = cv2.dilate(raster_mask(paths, width, height), np.ones((3, 3), np.uint8)) > 0
    clips = {clip['id']: clip for clip in report['artworkPaths']}
    parcels = {parcel['id']: parcel for parcel in report['parcels']}
    for area in config['areas']:
        clip = area.get('boundary') or (clips[area['clip']] if area.get('clip') else parcels[area['parcel']])
        mask = raster_mask([svg_path(clip['path'], transform=clip.get('transform', ''))], width, height)
        if area.get('parcel'):
            parcel = parcels[area['parcel']]
            if parcel['featureKind'] != 'space':
                raise ValueError(f'{area["id"]} does not reference an amenity')
            mask = np.minimum(mask, raster_mask([svg_path(parcel['path'])], width, height))
        yield area['id'], np.where(protected, 0, mask).astype(np.uint8)


def photo_crop(photo, mask, rotation=0, focal=(.5, .5)):
    """Fit without stretching in the area's orientation, then apply its exact silhouette."""
    bounds = Image.fromarray(mask).getbbox()
    local_mask = Image.fromarray(mask).crop(bounds)
    straight_mask = local_mask.rotate(-rotation, expand=True, resample=Image.Resampling.BICUBIC)
    interior = straight_mask.getbbox()
    size = (interior[2] - interior[0], interior[3] - interior[1])
    fitted = ImageOps.fit(photo.convert('RGB'), size, Image.Resampling.LANCZOS, centering=tuple(focal))
    frame = Image.new('RGB', straight_mask.size)
    frame.paste(fitted, interior[:2])
    rotated = frame.rotate(rotation, expand=True, resample=Image.Resampling.BICUBIC)
    left = (rotated.width - local_mask.width) // 2
    top = (rotated.height - local_mask.height) // 2
    cropped = rotated.crop((left, top, left + local_mask.width, top + local_mask.height))
    return bounds, cropped, local_mask


def build_reviewed_artwork():
    report = read_json('public/project/extraction-report.json')
    runtime = read_json('src/data/project-map.json')
    config = read_json('src/data/amenity-artwork.json')
    if config['sourcePage'] != report['page'] or hashlib.sha256(SOURCE.read_bytes()).hexdigest() != report['sourceSha256']:
        raise ValueError('Review the artwork clips against the current source PDF first')
    with fitz.open(SOURCE) as document:
        page = document[config['sourcePage'] - 1]
        pixmap = page.get_pixmap(matrix=fitz.Matrix(SCALE, SCALE), alpha=False)
    original = Image.frombytes('RGB', (pixmap.width, pixmap.height), pixmap.samples).convert('RGBA')
    alpha = np.zeros((original.height, original.width), dtype=np.uint8)
    detail_masks = {id: np.zeros_like(alpha) for id, detail in config['details'].items() if 'areas' in detail}
    areas = {area['id']: area for area in config['areas']}
    for id, mask in map_masks(config, report, runtime):
        if not mask.any():
            raise ValueError(f'Reviewed artwork {id} has no visible area')
        np.maximum(alpha, mask, out=alpha)
        area = areas[id]
        if area.get('photo'):
            with Image.open(PUBLIC / config['photos'][area['photo']]['src'].lstrip('/')) as photo:
                bounds, fitted, local_mask = photo_crop(photo, mask, area.get('rotation', 0), area.get('focal', (.5, .5)))
            original.paste(fitted, bounds[:2], local_mask)
        for detail_id, target in detail_masks.items():
            if id in config['details'][detail_id]['areas']:
                np.maximum(target, mask, out=target)
    original.putalpha(Image.fromarray(alpha))
    original.save(PUBLIC / config['layer'].lstrip('/'), quality=90, method=5)
    for id, mask in detail_masks.items():
        detail = original.copy()
        detail.putalpha(Image.fromarray(mask))
        crop = detail.getchannel('A').getbbox()
        if crop is None:
            raise ValueError(f'{id} has no reviewed artwork to show in its details')
        detail.crop(crop).save(PUBLIC / config['details'][id]['src'].lstrip('/'), quality=90, method=5)


if __name__ == '__main__':
    build_reviewed_artwork()
