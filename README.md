# Ambrosia Metro Homes ? local digital map

## Run

```powershell
npm install
npm run dev -- --host 127.0.0.1 --port 5180
```

Open http://127.0.0.1:5180/. `npm run build` checks TypeScript and produces a local production build. Supabase and Docker are not required for this version. Nothing is deployed.

## Digital layout

- The opening screen is a tilted interactive **digital vector map**, not the promotional brochure. It uses 901 closed parcel outlines derived from the original PDF.
- All **315 Sector 5 workbook records** have source-matched outlines. Grouped text labels are split using character boxes. Plot 889 preserves its curved boundary. The visible outlines of 04/05 were linked by visual review, neighbouring labels and matching printed areas.
- Hover or keyboard-focus a coloured plot to lift it and view its number, area, status and configured price. Click, Enter or phone tap opens details. Drag to pan; use the zoom/reset controls for smaller plots.
- **2D map** provides a flat zoomable map. **All roads** shows the source-derived road network across the full project. Other sectors' parcels are not yet individually digitised. **Source** displays the original plan for comparison.
- Road surfaces are traced from neutral-grey connected regions in the source image, with known parcel interiors excluded. They are source-derived drafts, not survey-certified road boundaries. Readable road widths come from original labels; corrupt labels such as `930 FEET` are shown as width-to-verify.
- Parcels missing from the availability workbook appear as grey context, with unknown area and availability; they cannot be booked. Plot 906 has a mapped location but its formula-derived total is not a valid individual area.
- The source has a duplicate label 770, excluded from mapping, and a minor (~2.13%) printed overlap between context outlines 43/44. These discrepancies are recorded, not silently reshaped. None affects the 315 inventory identities.

## Sources and measurements

Open **More ? Source audit & digital map** for:

1. All 315 inventory matches, provenance, area issues and CSV export.
2. The ZIP's 11 original document records, SHA-256 hashes and 12 review images/pages. The layout PDF is byte-identical to the workspace original. Repeated measurement scans/photos remain available as evidence.
3. Local Windows OCR drafts for all 11 measurement images/pages. The clearest S-3 scans are structured into 65 rows covering 133 plot numbers. Seven workbook comparisons show differences of 0.33?0.97 sq ft. These are unapproved evidence and never overwrite inventory automatically.

Handwritten sector identification, OCR values, grouped plot ranges and units require confirmation. A dimensional formula is not a set of surveyed side lengths. No facing direction, park, landmark, frontage or additional measurement has been invented.

## Local data

Inventory and requests persist in browser storage under `amh-local-v1`. Source boundary updates are attached on load while retaining customer bookings and status edits. There are 362 workbook entries overall; Sector 5 initially has 314 Available and one Unverified area (906).

**More ? Download backup** exports browser data. Back up before clearing browser storage. The demo-role selector previews sales/admin workflows; it is not secure authentication. Local requests do not collect payments, upload receipts, or offer shared multiuser concurrency. Supabase remains future work.

## Reproduce the source audit

Python helpers use PyMuPDF, Pillow and OpenCV. Shapely is optional for extra topology checks. The local OCR helper uses Windows' installed English OCR engine.

```powershell
python scripts/extract_boundaries.py
python scripts/catalogue_sources.py
.\scripts\read_measurements.ps1
python scripts/structure_measurements.py
python scripts/extract_roads.py
python scripts/build_digital_map.py
python scripts/check_source_audit.py
```

The order matters: boundary extraction writes full evidence, digital-map generation saves original paths to `public/source-boundary-evidence.json` and keeps a smaller geometry bundle in `src/data/boundaries.json`.

Outputs include the digital SVG maps, coordinate metadata, original source paths/labels, road-tracing evidence, source manifest, unapproved measurement drafts, and JSON/CSV reconciliation reports in `public/`. Cropped and full source images remain available alongside them.

## Validation

- TypeScript and Vite production build pass.
- Source checks cover all 315 identities, character-split labels, manual 04/05 references, curved 889, coordinate bounds, polygon validity, source-label containment, and documented overlap exceptions.
- Source-document counts, preview files, OCR draft flags, measurement rows/ranges and workbook comparison counts are checked.
- Original browser bookings and status edits are retained when attaching updated boundaries.
- Clean sector/project digital SVGs have been rendered and visually inspected as static assets.
- Full browser interaction and phone-size visual testing remain pending: Chrome debugging could not connect and Edge's GPU process failed in this environment. These have not been presented as passing.


## All five sectors and checked dimensions

Use the sector button in the page header to choose Sector 1, 2, 3, 4 or 5. Lists, search, filters, requests, follow-ups and status counts are scoped to that sector. Switching resets the selected plot, filters and pagination. Project overview summarises all 362 baseline entries (12 / 8 / 7 / 20 / 315). Sector 5 has the linked interactive map; sectors 1-4 show map preparation status and provide inventory and a project-roads reference.

The local store merges the original baseline with saved edits, so older stores missing a sector gain its source inventory without losing existing bookings, rates, customers or active token/sold statuses. The selected sector is retained in browser storage.

S-3 source dimensions are now connected to plot details. The two scanned pages were visually transcribed into 65 checked rows covering 133 plot numbers. Seven of those plots are in the available inventory (81-86 and 130). To see them, choose Sector 3, open Plots, and select a plot. Other sectors do not inherit the same-numbered S-3 measurements.

The detail panel shows the original metre expression, optional converted feet, printed areas, workbook/current area, source scan and grouped-row context. Source checked means the transcription was checked against the supplied scan, not a survey certification. No frontage, depth, facing or unprinted side lengths are inferred. Raw OCR drafts remain distinct from this checked transcription.

The seven scanned S-3 available areas differ from the workbook by 0.33-0.97 sq ft; these are displayed for review without changing inventory/pricing. Plot 84 has an additional source discrepancy: its formula yields 237.25 sq m, while the scan prints 237.27 sq m. Both are retained with a warning. Plot 130's missing OCR brackets/division were repaired from its scan. A decimal comma in Plot 10's square-metre area is parsed as 235.12, not 23512.

`src/data/measurements-reviewed.json` stores the checked measurement expressions, individual plot/range links, page provenance and hashes. `public/inventory-reconciliation.json` and CSV now cover all 362 inventory entries: 315 linked Sector 5 outlines and 47 records awaiting map preparation.

After the OCR/geometry pipeline, generate these outputs with:

```powershell
python scripts/build_reviewed_measurements.py
python scripts/build_sector_audit.py
node scripts/check_local_data.cjs
```

The local-data checks cover sector isolation, grouped ranges, repaired formulas, metre/feet conversions, the printed Plot 84 discrepancy, rendered measurement details, all-sector audit counts, and preservation of saved bookings/rates/statuses.


### Plot explorer workspace

The main screen opens directly into a flat source-derived map. Search the active sector by plot number or enter a sector/plot pair such as `3-81` or `Sector 5 Plot 81`. Other sector inventories retain their map-pending state. Availability and area filters dim unmatched parcels while retaining the project context.

Fit sector and Fit project only move the camera; all 901 checked Sector 5 boundaries remain interactive. Map layers independently control source road surfaces, source road labels and scan imagery. The optional tilted overview is available from Layers. Hover previews include configured prices; selection opens a desktop side panel or a compact, expandable phone panel. Booking remains a focused local dialog. Source measurements, units, discrepancies and audit links remain in expanded details.

Saved boundaries remain in their original crop coordinate system. `src/lib/mapFeatures.ts` converts them at the rendering boundary into the full source PDF coordinate system used by roads and imagery. `scripts/build_digital_map.py` regenerates `src/data/project-map.json` alongside the digital maps. Storage keys, plot IDs, saved rates and booking associations are unchanged.

Verification: `npm run build`, `node scripts/check_local_data.cjs`, `node scripts/check_map_features.cjs`, and `python scripts/check_source_audit.py`. For optional browser QA, launch the dev server on port 5199 and a separate headless Chrome profile with CDP port 9223, then run `node scripts/browser-check.mjs` (`CDP_PORT` can override the debugger port). Screenshots are saved under `.cache`. Browser checks cover desktop and 320/390/767px phone widths, selection, both fit controls, expandable details, booking dialogs and cross-sector search.
