# Ambrosia Metro Homes — Local Plot Sales and Booking App

## Goal

Build a mobile-first web app for salespeople and admins to view plot availability, submit token requests, and manage sales, starting with Sector 5. All development, data, file storage, and testing remain local. There will be no deployment or publishing.

## Confirmed product decisions

- Users: salespeople and admins; customer self-service is outside the first version.
- Booking requests require admin approval. Submitting a request blocks a plot; opening or selecting it does not.
- Admin confirms token receipt, and marks a plot Sold when the sale agreement is confirmed.
- Token bookings do not expire automatically. Admin reviews overdue follow-ups and releases plots manually.
- Payment records are manual. No online payments, refunds, or instalment accounting.
- Plot prices use a sector rate per square foot with optional per-plot overrides.
- Plot information includes area, side dimensions, facing, road width, corner/park-facing flags, price breakdown, photos, booking history, and north/south/east/west surroundings.
- Admin can edit inventory, map boundaries, rates, users, and booking details. Changes are audited with actor, timestamp, and prior values.
- First release starts with Sector 5, then sectors 1–4.
- Interface defaults: English, INR, square feet, and India time.
- The app is local-only. No cloud database, hosting, deployment, or publishing.

## Technology

- React 19, Vite, TypeScript.
- Tailwind CSS, shadcn/ui, lucide-react.
- Local Supabase (PostgreSQL, Auth, private Storage, Realtime) managed with Docker and the Supabase CLI.
- React-Leaflet using `L.CRS.Simple`; Leaflet-Geoman for admin polygon editing.
- SheetJS for Excel parsing and browser-side import preview.
- `browser-image-compression` for receipt photo compression.

## Screens and workflows

### Login and permissions

- Admin-created email/password accounts; public sign-up disabled.
- Admin manages staff accounts. Salespeople see inventory and their own customer/booking information; other customers remain private.
- Enforce roles and permissions in database RLS and restricted server functions, not only in the UI.
- Provide local development admin and salesperson setup instructions. Keep privileged keys server-side.

### Dashboard

- Counts for Available, Pending approval, Token taken, Sold, Unverified, and Unavailable plots.
- Admin dashboard includes pending approvals, overdue follow-ups, and recent activity.
- Salesperson dashboard includes their requests and follow-ups.

### Sector map and synchronized list

- Sector 5 first; other sectors appear as awaiting setup.
- Raster map background with verified interactive plot polygons.
- Pan, pinch-to-zoom, fit-to-sector, plot-number search, and filters by status, area, price, facing, corner, and park-facing.
- Map, selected plot, and list stay synchronized. On mobile use a list and detail drawer.
- Use status colours plus text labels: Available green, Pending approval blue, Token taken amber, Sold red, Unverified/Unavailable grey.

### Plot details

- Project, sector, optional block, plot number, area in square feet and square yards.
- Side dimensions, frontage, depth where relevant, and shape; support irregular polygons.
- Facing direction, adjoining road width, corner and park-facing flags.
- North, south, east, and west surroundings, including adjacent plot IDs and verified features.
- Rate, base price, premiums, discounts, additional charges, and total.
- Photos/captions, status, and permitted booking history.
- Unknown or unchecked information displays “Not verified”; never infer dimensions from the drawing.

### Booking and sale

- Capture customer name/phone, token amount, payment date/method/reference, receipt image, follow-up deadline, and notes.
- Compress receipt images and store them in a private local bucket. Validate file type/size and restrict access.
- An atomic database RPC locks and checks the plot, calculates price from verified data, saves a quotation snapshot, creates the request, changes status, and writes an audit event in one transaction.
- A partial unique index prevents multiple active blocking bookings for a plot. An idempotency key prevents duplicate submissions on retries. Concurrent losers receive a clear unavailable response.
- Admin approval changes Pending approval to Token taken; rejection returns it to Available with a reason.
- Admin sale agreement confirmation changes Token taken to Sold, recording agreement date/reference.
- Overdue follow-ups are alerts only. Admin cancellation requires a reason and refund outcome before release. Sale reversal requires an explicit admin action and reason.
- No online payment collection, automatic token expiry, automated refunds, or instalment ledger.

### Pricing

- Sector rate per square foot with optional plot override.
- Total = verified area × applicable rate + premiums + additional charges − discount.
- Money and area use decimal database types; named price components are INR amounts. Unconfigured components default to zero; do not invent taxes/fees.
- Booking stores quoted area, rate, components, and total as immutable snapshots. Later inventory edits do not rewrite prior quotes. Corrections to a booking quote are explicit and audited.

### Admin tools

- Manage users, sector rates, plot inventory/details, photos, surroundings, map boundaries, approvals, cancellations, sale confirmation, audit history, and CSV reports.
- Reports: inventory by sector/status, approvals, overdue follow-ups, salesperson activity, token receipts, agreed sale values.
- Keep token receipts and agreed sale values separate.
- User creation/disabling runs through a protected local server function; never expose service-role credentials in browser code.

## Data preparation

- Supplied workbook has 362 rows marked available across sectors 1–5, including 315 available Sector 5 entries. This is not proof of the total plot count on the map.
- Plot identity is sector plus plot number because numbers may repeat.
- Import wizard previews normalized rows, duplicate IDs, missing/non-positive areas, unsupported statuses, and formulas in plot-area cells. Server revalidates before commit.
- Sector 5 plot 906 has a total formula in its area cell. Flag it and require a verified individual area; do not guess a replacement.
- Plots absent from the available workbook remain Unverified until reconciled. Re-import must not overwrite booking/status data silently.
- Rasterize the supplied PDF to local assets. Extract or trace plot boundaries, then visually verify plot number and boundary associations. Document map pixel dimensions/version and store polygon coordinates consistently.
- Admin map editor draws/edits/removes boundaries, assigns plots, and saves/cancels edits. Reject invalid geometry and conflicting active boundaries.
- A plot is bookable only when identity, boundary, area, status, and price are verified.

## Database and local infrastructure

- Migrations for profiles/roles, sectors/map versions, plots and boundaries, dimensions/surroundings/photos, bookings and quotation/payment snapshots, and append-only audit events.
- Restricted transactional functions for booking, approval, rejection, cancellation/release, sale confirmation/reversal, import, and audited inventory/map edits.
- RLS protects private customer and receipt data and prevents salespeople from changing roles, prices, statuses, or audit history.
- Publish only inventory availability changes over Realtime; never broadcast private customer/payment details.
- On reconnect, refresh inventory; always check server state on booking. Booking requires connectivity.
- Local Supabase stack uses Docker. Back up database and locally stored files together.

## Implementation sequence

1. Scaffold Vite/React project, local Supabase configuration, environment example, and setup instructions.
2. Implement schema/migrations, Auth roles, RLS, transactional booking and status functions, and local seed/setup workflow.
3. Implement spreadsheet validation/import and reconcile Sector 5 records.
4. Prepare raster map and verified Sector 5 polygons; implement Geoman editor.
5. Build dashboard, map/list, search/filter, plot detail drawer, and booking form.
6. Build admin workflows, private image storage, reports, and Realtime availability.
7. Run requested checks, fix issues, and document local operation and backup/restore.

## Acceptance checks

- Import parser flags Sector 5 plot 906 formula and duplicate sector/plot IDs; no silent corrections.
- Map polygons align with the source layout; search and selection highlight the correct plot; mobile list and map remain synchronized.
- Verified area/rate produces correct price; booking quote stays unchanged after later rate edits.
- Concurrent requests for one plot result in exactly one active booking; retries do not duplicate it.
- Approval, rejection, overdue follow-up, cancellation/release, sale confirmation, and reversal follow the allowed transitions and create audit records.
- Salesperson/admin permissions, disabled account access, private receipts, and customer-data isolation are enforced.
- Local backup/restore includes both database and stored files.

## Local deliverables and limits

- Complete source, SQL migrations, local functions, map assets, import utility, generated database types, tests, `.env.example`, and local run/backup instructions.
- Local development uses localhost. Physical phone access over the local network is not part of the initial setup.
- Docker Desktop must be installed and running. Initial environment inspection found Node/npm/Git, but Docker and Supabase CLI were not on PATH; add setup checks and clear instructions.
- No deployment, cloud services, customer portal, online payments, instalment accounting, native Android app, or automated SMS/WhatsApp.

## Decisions awaiting user confirmation

These details have not been supplied, so implementation must keep them configurable or mark data unverified rather than inventing values:

- Verified source/person responsible for confirming plot dimensions, facing, surroundings, road widths, and booking statuses.
- Staff login identifiers and password setup/reset procedure.
- Whether payment receipts are required or optional, accepted file types, and maximum upload size.
- Price component policies and whether a rate override/discount needs a reason or second approval.
- Which admin actions require a second approver, if any.
- Which exact PDF page/region and map revision represent the authoritative Sector 5 layout; the supplied PDF currently has one page.
- Local computer's Docker Desktop availability and whether installation/setup guidance is sufficient.


## Implemented source audit and digital map

- All 315 Sector 5 inventory outlines are now source-matched, including grouped labels, curved Plot 889 and visually linked 04/05.
- A clean digital map displays 901 source parcel outlines; unknown availability remains grey context.
- Source-derived roads are available for Sector 5 and across the project. Corrupt source road-width labels remain unverified.
- Source audit UI provides catalogue/hash records for all ZIP documents, reconciliation CSV, full source references, and unapproved measurement OCR/drafts.
- Measurement drafts are evidence only. Source differences never silently replace approved inventory areas.
- Source discrepancy notes retain duplicate label 770 and minor context-outline overlap 43/44. Plot 906's area remains unverified.
- Static map review, build checks and source geometry/data checks pass. Interactive browser/phone checks remain pending because headless browser infrastructure failed.


## Implemented all-sector inventory and checked dimensions

- Selectable Sector 1-5 inventories, sector-scoped lists, filters, requests, metrics and source audits, with project summary.
- Sector 5 retains its linked map; other sectors explicitly show map preparation pending.
- Source-checked S-3 dimension expressions cover 133 plot numbers in 65 grouped rows. Seven available-list plots show metre/feet expressions, printed/current areas and source links.
- OCR drafts remain separate from source-checked records; source checking is not survey verification. No dimensions are assigned across sector identities.
- Preserved source area differences and the Plot 84 formula/printed-area discrepancy; repaired Plot 130 expression from the scan.
- Existing browser data is merged with missing baseline sectors without replacing bookings, rates or token/sold statuses.


## Implemented office operations

- Optional receipt images: bookings store a compressed JPG/PNG/WebP in the private `receipts` bucket; admins and the requesting salesperson can open signed links from Requests. Upload paths stay inside the submitting account's folder and the booking command re-checks that rule server-side.
- Availability changes are published over Realtime on the plots table only; private booking data is never broadcast. The four-second refresh remains as a fallback.
- Admin CSV reports from the Requests screen: token receipts, agreed sale values (kept separate), overdue follow-ups, inventory with verified details, and salesperson activity.
- Staff accounts screen for administrators, backed by a guarded `amh_staff_admin` function: create logins (passwords hashed through pgcrypto), change roles, and disable/enable access. Self-disable and self-demote are blocked, and a security-definer `amh_is_admin()` helper keeps the new staff policy recursion-free.
- Verified plots can record facing, adjoining road width, and corner/park-facing flags. Unconfirmed values remain "Not verified" in details and reports and never gate availability.
- `node scripts/check_shared_booking.mjs` covers the new rules: detail verification and clearing, receipt folder restrictions, staff lifecycle, disabled-account access, and admin-only staff reads — plus booking corrections, follow-up extensions, withdrawals, sale reversal, refund outcomes and staff password resets.
- Office inventory covers all five sectors: the remaining 47 workbook records (sectors 1–4) join the 315 Sector 5 plots, the booking command is sector-neutral, and the Requests screen, reports and View-request links follow the selected sector.
