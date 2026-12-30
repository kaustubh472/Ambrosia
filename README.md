# Ambrosia Metro Homes · local digital map

The detailed map contains **1,974 clickable plot outlines**. Plot fills default
to the original PDF colors, sampled from each source polygon's interior.
Availability remains in plot details; Layers → Plot colors can switch to status
colors. Numbers and square-foot areas recovered from outlined text are searchable
by sector and plot, including queries such as `4-45`.

All 362 supplied inventory records have map associations: 315 retain their
original Sector 5 identities, and 47 use source-boundary aliases. Inventory areas
and rates are retained separately from printed PDF areas.

Layers also provides amenity artwork, original PDF appearance, and an amenities
gallery. A north compass matches the PDF orientation. Two source shapes have no
printed plot number; three have missing or conflicting printed areas. Original
numbering discrepancies are retained rather than silently renumbered.

The **Amenity artwork** layer uses reviewed images from the supplied PDF in
their original map positions. Open spaces without a confirmed image stay green
and show their labels at close zoom. The gallery is kept separate from mapped
locations. Rebuild the artwork with `python scripts/build_amenity_artwork.py`
after changing its source manifest. Run `npm run check:amenity-artwork` to
check the image files and map mask. `node scripts/check_amenity_browser.mjs`
checks the layer, detail images, and gallery in Chrome with `playwright-core`
available. `AMH_PLAYWRIGHT` and `AMH_CHROME` can override the test paths.

To reproduce the deeper outline recognition with Windows English OCR installed:

```powershell
python scripts/prepare_map_ocr.py
.\scripts\read_map_labels.ps1
python scripts/recover_map_labels.py
python scripts/build_full_project.py
python scripts/check_pdf_completion.py
python scripts/check_project_areas.py
```

Committed recovery evidence and visual corrections are tied to the PDF hash.
`build_full_project.py` also refreshes the all-sector inventory audit. Browser
checks include `scripts/check_pdf_map_browser.mjs` for source colors, search,
gallery, compass and booking aliases, alongside the existing token checks.

The whole-project map opens with all six source sector labels. Zoom in to see
the original plot numbers and red printed square-foot areas. Layers includes
an independent **Printed areas (sq ft)** switch. Native area text is associated
with a parcel only when its anchor lies inside that boundary; text converted
to vector outlines is preserved visually without guessing numeric values.
Printed PDF areas are shown separately from inventory areas when available.

Click a linked plot to see its recorded status. In the office workspace, an
administrator verifies availability, area and price before a plot can
accept a token request. The map preview keeps source-only plots unverified.

Regenerate full-project assets with `python scripts/build_full_project.py`.
Check area units and associations with `python scripts/check_project_areas.py`.
With the local app on port 5199 and an isolated headless Chrome on port 9223,
run `node scripts/check_map_token_browser.mjs` for desktop/mobile selection,
status and area-layer checks. It restores the QA browser's saved
inventory after checking a sold plot.

## Run

```powershell
npm install
npm run dev -- --host 127.0.0.1 --port 5180
```

Open http://127.0.0.1:5180/. This starts the map preview. `npm run build` checks TypeScript and produces a local production build.

## Bookings in map preview

Without the office database, Requests works on this device. Switch **More → Map preview
permissions** to **Map editor** to verify a plot's availability, area, rate and facing —
the same gate the office applies before a plot accepts a token. Verified plots show
**Book token**; the request holds the plot as **Pending approval** on the map, and the
Map editor approves it, rejects it with a reason, releases it with a refund outcome,
confirms the sale with an agreement reference, or reverses a sale. Viewers can withdraw
their own pending requests and see the booking history on the plot. Everything stays in
this browser, travels with **Download browser backup**, and never reaches the office
database. Anyone on this device can click a plot and choose **Book this plot** — even
outlines without an inventory record (booking creates their record with the printed
area). Set an optional rate during booking or verify it later as Map editor. The map
switches to availability colors on the first booking so booked plots stand out, and
records travel with **Download browser backup** without ever reaching the office. For a public link, run `npm run share` — it serves the shared room from this Mac and prints an https link every device can open (manager actions need the room PIN)
database. Run
`AMH_CHROME="<chrome path>" node scripts/check_local_booking_browser.mjs` to exercise
the whole browser-booking lifecycle end to end.

## Office bookings

1. Install Docker Desktop or Podman and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). From the project folder, run `supabase start`, then `supabase status`. On an already running local stack, apply new migrations with `supabase migration up --local`.
2. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_ANON_KEY` to the local publishable or anon key shown by `supabase status`. Leave the URL at `http://127.0.0.1:54321` for testing on the host computer. Restart Vite after changing the file.
3. In local Supabase Studio, create accounts under **Authentication → Users** and mark their emails confirmed. Use individual passwords. In the Studio SQL editor, grant each account a role with its Auth user ID:

   ```sql
   insert into public.amh_staff (user_id, role)
   values ('<admin-user-uuid>', 'admin'), ('<salesperson-user-uuid>', 'sales');
   ```

   Set the staff row’s `active` value to `false` to remove office access. Public sign-up is disabled. After the first administrator signs in, **More → Staff accounts** creates further logins, changes roles and disables access inside the app, so the SQL above is only needed to bootstrap the first administrator.
4. Sign in from **Requests** or **Account**. All 362 office inventory records (sectors 1–5) start unverified. Before verifying any plot, reconcile its status with the current office records and any earlier browser bookings. Set ineligible plots to **Unavailable**. Workbook areas are suggestions until checked. Plot 906 needs an independently verified individual area.
5. For an office pilot, serve the built app and Supabase API using trusted HTTPS on the office network. Use that HTTPS API address as `VITE_SUPABASE_URL` before building. Keep Studio, PostgreSQL and privileged keys on the host. Open the same office app address from both staff devices. The app refreshes shared availability every few seconds. Test one verified plot with two salesperson accounts by opening the form on both devices and submitting both requests. One request should succeed. Then test manager approval and release. Only use test customer details during this check.

The database holds a plot when the first request is accepted and records its quoted price. Sales staff can see their own requests, and admins can review all requests. Approval confirms the token was received. Release and rejection require a reason. Sale confirmation requires an agreement reference. Payments are recorded manually.

Receipt images are optional: the booking form compresses a JPG/PNG/WebP receipt and stores it in the private `receipts` bucket, and admins and the requesting salesperson can open it from Requests. Availability changes are pushed with Realtime (plots table only — private booking data is never broadcast) and the periodic refresh remains as a fallback. Administrators can download CSV reports from the Requests screen — token receipts, agreed sale values, overdue follow-ups, inventory and salesperson activity — with token receipts and agreed sale values kept as separate files. Verified plots can also record facing, adjoining road width and corner/park-facing flags; anything unconfirmed stays “Not verified” in details and reports.

The full lifecycle is closed: administrators correct booking details (customer, phone, token, payment reference, dates — including extending follow-up deadlines) with the previous values audited; **Reverse sale** returns a wrongly confirmed sale to the pool with a required reason; releasing a plot records the **refund outcome** next to the reason; salespeople can **withdraw** their own pending request; held plots show **View request** to jump straight to their booking, and plot details list the plot's booking history. More → **Audit history** lists every staff action with before/after values, the Overview screen shows recent activity, the verify form prefills the sector's last verified rate, and staff accounts support in-app password resets.

Run `node scripts/check_shared_booking.mjs` to exercise the SQL against embedded PostgreSQL (`@electric-sql/pglite` is a dev dependency); it covers exclusive holds, quote history, verified plot details, receipt folder rules and the staff administration lifecycle. Run `node scripts/check_office_browser.mjs` with `playwright-core` and Chrome to check the screens against a simulated office API (both packages are dev dependencies). Run `node scripts/check_mobile_browser.mjs` to sweep every screen at 390px and 320px phone sizes — it signs in through the simulated office API, opens the map, plot details, booking and verify sheets, reports, staff and source screens, and fails when anything overflows the phone layout viewport; screenshots land in `.cache/mobile-*.png`. `AMH_PGLITE`, `AMH_PLAYWRIGHT` and `AMH_CHROME` can point to alternative installations and Chrome paths.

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

Historical browser inventory and requests persist under `amh-local-v1`. In map preview, **More → Download browser backup** exports them. **Restore browser backup** validates a JSON backup and previews its contents before replacing the browser records. Export any browser records needed for reconciliation before connecting the office database.

For the office pilot, use PostgreSQL’s `pg_dump --format=custom` against the local database connection shown by `supabase status`. Keep the full dump, including Auth users and AMH tables, in a restricted backup folder. Test `pg_restore` on an isolated Supabase instance with the same versions and confirm that staff can sign in and see the expected plot, booking and audit records before relying on the backup. The browser backup holds preview data only.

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

- The **Plot dimensions (ft)** layer displays reviewed measurements at close zoom when they fit beside existing labels. Selected plots retain a dimension callout at every zoom, and details default to converted feet with original metres available. Coverage is currently 133 Sector 3 plots; other plots explicitly show that dimensions are unavailable. `node scripts/check_dimensions_browser.mjs` checks fitting, area-label collisions, source/inventory selection, conversions, grouped and irregular formulas, layer controls, missing data and mobile layouts using the local server/CDP browser described below.
- Plot-area labels fit within their own rotated source polygons, with per-plot clipping. `src/data/road-label-reviews.json` retains 53 visually checked road names omitted by PDF text extraction because they were converted to outlines. Run `node scripts/check_label_map_browser.mjs` with the local server and CDP browser described below to check label bounds, neighbourhood road names and layer controls.
- Full-project roads use joined PDF vector footprints, including Sector 5's tiled grey road pattern. Source edge ink is covered before smoothing; exact plots, spaces, amenities and canal outlines are excluded last. Roads are not extended from labels. `python scripts/build_full_project.py` rebuilds both the static and interactive road surfaces (requires Shapely).
- Run `python scripts/check_road_geometry.py` for source coverage, preserved endings, plot exclusions and road/plot edge contact across all five sectors. With the dev server on port 5199 and Chrome CDP on 9223, `node scripts/check_road_map_browser.mjs` checks close zoom around plots 82/81, sector 6, selection and labels; screenshots are saved in `.cache/road-*.png`.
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

Fit sector and Fit project only move the camera; all 901 checked Sector 5 boundaries remain interactive. Map layers independently control source road surfaces, source road labels and scan imagery. The optional tilted overview is available from Layers. On touch screens it supports pinch-to-zoom anchored under your fingers, double-tap to zoom in, and its own zoom buttons; one finger pans and a tap opens plot details. Hover previews include configured prices; selection opens a desktop side panel or a compact, expandable phone panel. Booking remains a focused local dialog. Source measurements, units, discrepancies and audit links remain in expanded details.

Saved boundaries remain in their original crop coordinate system. `src/lib/mapFeatures.ts` converts them at the rendering boundary into the full source PDF coordinate system used by roads and imagery. `scripts/build_digital_map.py` regenerates `src/data/project-map.json` alongside the digital maps. Storage keys, plot IDs, saved rates and booking associations are unchanged.

Verification: `npm run build`, `node scripts/check_local_data.cjs`, `node scripts/check_map_features.cjs`, and `python scripts/check_source_audit.py`. For optional browser QA, launch the dev server on port 5199 and a separate headless Chrome profile with CDP port 9223, then run `node scripts/browser-check.mjs` (`CDP_PORT` can override the debugger port). Screenshots are saved under `.cache`. Browser checks cover desktop and 320/390/767px phone widths, selection, both fit controls, expandable details, booking dialogs and cross-sector search.
