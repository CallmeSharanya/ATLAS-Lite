# Atlas Lite: Build Spec for an AI Coding Tool


## 0. Rules for the AI 

```text
You are helping a beginner build "Atlas Lite" from SPEC.md.
- Read SPEC.md first. Implement ONLY the phase I name. Do not start other phases.
- Keep code simple and commented. Prefer boring, well-known solutions.
- Ask before adding any dependency that SPEC.md does not list.
- Never put secrets in code or in files other than .env.local / worker/.env. Never print secrets.
- Every server route validates its input and returns clear JSON errors.
- When done, tell me: files changed, the exact commands to run, and what I should see.
- If something in SPEC.md is unclear or a library API seems different from what SPEC.md says, say so and check the library docs instead of guessing.
```

## 1. Product summary and user flows

**Atlas Lite** is a mobile-first website for 3D Gaussian-splat heritage scenes. Scans are produced by the free Scaniverse app (exported as PLY), uploaded to S3, converted to a 4-level quality ladder (SOG files) by a worker, and viewed in the browser with adaptive loading, hotspots and evidence-labelled narration.

**Flow A: find or scan (visitor)**
1. Home page, button "Find or scan this place". Ask for geolocation.
2. Call `GET /api/places/nearby`. Cases:
   - A **ready** place within the radius: show it (up to 3 cards) with "Open 3D".
   - A place nearby with status `uploaded` or `processing`: show "This place was scanned and is being prepared" and refresh every 10 s.
   - Nothing nearby: "Nobody has scanned this place yet. Be the first." Button goes to `/scan`.
3. Geolocation denied or unavailable: show "Browse all places" (`GET /api/places`) and explain why.

**Flow B: scan a new place** (`/scan` wizard)
1. Rules screen with a required checkbox: "No identifiable people appear in my scan and I have permission to scan this site."
2. Instructions screen: open Scaniverse, record a splat scan, then Share, Export Model, PLY; save to Files or Downloads. Tips: overcast light, slow movement, avoid shiny surfaces and people.
3. Upload screen: place name, upload code (the shared passphrase), the PLY file (`accept=".ply"`), location prefilled from GPS and shown with its accuracy (warn if accuracy is worse than 100 m). Upload straight to S3 with a progress bar.
4. Redirect to `/p/<id>`. The page polls every 5 s and shows a status stepper until the place is ready, then shows the viewer.
5. Duplicate guard: if the server answers 409 (a place already exists within 30 m), show the existing place instead.

**Flow C: view** (`/p/<id>`): loads the package, adaptive viewer, hotspot overlay, narration panel with audio and labelled claims, "Save for offline" button.

**Flow D: admin** (`/admin`, `/admin/<id>`): token login, list places, delete, orientation presets, author mode for hotspots, narration and sources editors.

## 2. Tech stack

| Part | Choice |
| --- | --- |
| Web app and API | Next.js (App Router), TypeScript, Tailwind CSS. API as route handlers with `export const runtime = 'nodejs'` |
| Storage | AWS S3, SDK v3: `@aws-sdk/client-s3`, `@aws-sdk/s3-presigned-post`, `@aws-sdk/s3-request-presigner` |
| 3D viewer | `playcanvas` (engine), client-side only (dynamic import, SSR disabled) |
| Worker | Python 3.10+, `boto3`, `plyfile`, `gTTS`, `python-dotenv`; calls the `splat-transform` CLI (`npm install -g @playcanvas/splat-transform`) |
| Hosting | Vercel (web app). The worker runs on the developer's laptop |
| Database | None. Metadata lives as JSON files in S3 (fine for tens to low hundreds of places) |

## 3. Environment variables

| Variable | Used by | Meaning |
| --- | --- | --- |
| `AWS_REGION` | web, worker | For example `ap-south-1` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | web, worker | IAM user keys (server side only) |
| `S3_BUCKET` | web, worker | Bucket name |
| `UPLOAD_CODE` | web | Shared passphrase required to create places and upload |
| `ADMIN_TOKEN` | web | Password for admin endpoints |
| `NEARBY_RADIUS_M` | web | Default 75 |
| `DUPLICATE_RADIUS_M` | web | Default 30 |
| `MAX_UPLOAD_MB` | web | Default 500 |
| `SPLAT_CPU` | worker | `1` adds `-g cpu` to splat-transform |
| `POLL_SECONDS` | worker | Default 15 |

Provide `.env.example` files with placeholders. Compare secrets with a constant-time comparison.

## 4. S3 layout and data schemas

```text
places/<id>/meta.json                 place record and status
places/<id>/raw/scan.ply              original upload (never modified)
places/<id>/pkg/manifest.json         written by the worker
places/<id>/pkg/r0.sog ... r3.sog     quality ladder
places/<id>/content/hotspots.json     authored in admin
places/<id>/content/sources.json      authored in admin
places/<id>/content/narration/<hid>.<lang>.json
places/<id>/content/audio/<hid>.<lang>.mp3     made by the worker
```
`pkg/` is generated and may be overwritten. `content/` is authored and must never be touched by the worker, except to add audio.

**Place id:** 8 random lowercase hex characters.
**Status values:** `awaiting_upload`, `uploaded`, `processing`, `ready`, `failed`.

**meta.json**
```json
{
  "id": "a1b2c3d4",
  "name": "Old temple doorway",
  "lat": 12.9716,
  "lng": 77.5946,
  "accuracy_m": 15,
  "status": "ready",
  "created_at": "2026-10-28T10:00:00Z",
  "uploaded_at": "2026-10-28T10:05:00Z",
  "ready_at": "2026-10-28T10:20:00Z",
  "raw_bytes": 180000000,
  "orientation_euler_deg": [0, 0, 0],
  "error": null
}
```

**pkg/manifest.json**
```json
{
  "schema": 1,
  "place_id": "a1b2c3d4",
  "source": {"tool": "scaniverse", "ply_sha256": "abc123", "splats": 900000, "sh_degree": 3},
  "tooling": {"splat_transform": "x.y.z", "python": "3.11"},
  "rungs": [
    {"id": "r0", "file": "r0.sog", "bytes": 6300000, "splats": 90000, "sh_degree": 0, "min_device_memory_gb": 1},
    {"id": "r1", "file": "r1.sog", "bytes": 14000000, "splats": 225000, "sh_degree": 1, "min_device_memory_gb": 2}
  ],
  "built_at": "2026-10-28T10:20:00Z"
}
```
The number of rungs may be fewer than four. The viewer must work with any count of 1 or more.

**content/hotspots.json**
```json
[
  {"id": "h1", "label": "Carved arch", "position": [0.4, -0.2, 1.1]}
]
```
Positions are in viewer world coordinates (after the orientation rotation), so no extra transform is needed.

**content/narration/h1.en.json**
```json
{
  "hotspot_id": "h1",
  "language": "en",
  "status": "approved",
  "reviewer": "A. Student",
  "updated_at": "2026-10-28T11:00:00Z",
  "claims": [
    {"text": "The arch is part of the original entrance.", "label": "documented", "source_ids": ["S1"]},
    {"text": "Locals say a market once stood here.", "label": "oral_tradition", "source_ids": ["S2"]},
    {"text": "Its exact date could not be verified.", "label": "unverified", "source_ids": []}
  ]
}
```

**content/sources.json**
```json
[
  {"id": "S1", "type": "publication", "title": "Example survey report", "uri_or_note": "Library shelf 4", "license_or_permission": "Fair use citation", "retrieved_on": "2026-10-01"}
]
```
`type` is one of `archival`, `publication`, `interview`, `community`.

**Narration validation rules** (one shared function used by the API; also unit-test it)
- `label` must be `documented`, `oral_tradition` or `unverified`.
- `documented` and `oral_tradition` claims need at least one `source_ids` entry, and every id must exist in `sources.json`.
- `status: "approved"` requires a non-empty `reviewer` and at least one claim.
- A draft may be saved with errors. Approving with errors returns 422 with a list of messages.

## 5. API spec

Auth headers: `x-upload-code` (must equal `UPLOAD_CODE`) and `x-admin-token` (must equal `ADMIN_TOKEN`). Wrong or missing: 401. All errors: `{ "error": "message" }`.

| Endpoint | Auth | Behaviour |
| --- | --- | --- |
| `GET /api/health` | none | Lists at most 1 object in the bucket, returns `{ ok: true, bucket, region }` |
| `GET /api/places` | none | List of `{id, name, lat, lng, status}` for places that are not `awaiting_upload` |
| `GET /api/places/nearby?lat&lng&radius` | none | Places within radius (default `NEARBY_RADIUS_M`), sorted by distance, each with `distance_m`. Excludes `awaiting_upload` and `failed`. Uses the haversine formula |
| `POST /api/places` | upload code | Body `{name, lat, lng, accuracy_m?, consent: true}`. If a place with status `uploaded`, `processing` or `ready` exists within `DUPLICATE_RADIUS_M`: 409 with `{existing: {id, name, status}}`. Otherwise create `meta.json` with `awaiting_upload` and return `{id, upload: {url, fields}}` |
| `POST /api/places/{id}/complete` | upload code | `HEAD` the raw object. If missing, 400. If larger than `MAX_UPLOAD_MB`, delete it and 400. Otherwise set `status: uploaded`, `uploaded_at`, `raw_bytes` |
| `GET /api/places/{id}` | none | Public fields of `meta.json` (no signed URLs) |
| `GET /api/places/{id}/package` | none | Only when `ready`, else 409. Returns `{meta, manifest, hotspots, narrations, sources}`. Each rung gets a signed `url` (GET, 1 hour). Only `approved` narrations are included, each with `audio_url` if the mp3 exists |
| `PATCH /api/places/{id}/meta` | admin | Update `name` and `orientation_euler_deg` only |
| `PUT /api/places/{id}/hotspots` | admin | Replace the list. Validate ids, labels, 3-number positions |
| `PUT /api/places/{id}/sources` | admin | Replace the list |
| `PUT /api/places/{id}/narration/{hid}.{lang}` | admin | Validate. On approving, delete any existing audio mp3 for it so the worker regenerates it |
| `DELETE /api/places/{id}` | admin | Delete every object under `places/<id>/` (paginate and batch delete), then list the prefix and return `{deleted: n, remaining: 0}`. Fail loudly if anything remains |

**Presigned upload:** use `createPresignedPost` for key `places/<id>/raw/scan.ply`, expiry 15 minutes, with the condition `content-length-range` from 1 MB to `MAX_UPLOAD_MB`. The browser sends `multipart/form-data` with the returned `fields` first and the `file` field last. Use `XMLHttpRequest` for upload progress.

**List and nearby:** list the `places/` prefix with the delimiter `/`, read each `meta.json` in parallel, and cache the result in memory for 30 seconds. Invalidate the cache on writes.

## 6. Screens

| Route | Content |
| --- | --- |
| `/` | Title, one-sentence explanation, big button "Find or scan this place", link "Browse all places" |
| `/scan` | Wizard from Flow B |
| `/p/[id]` | Status stepper while not ready. Viewer when ready |
| `/admin` | Password field (stored in `sessionStorage`, sent as `x-admin-token`), table of places with status, Open, Edit, Delete (with confirm) |
| `/admin/[id]` | Viewer in author mode, orientation presets, hotspot list, narration editor, sources editor |
| `/demo` | Viewer test page (Phase 4) |

Mobile-first design: large touch targets, readable text, high contrast. Subtitles and transcript must always be visible for narration. Keep the interface in plain language.

## 7. Viewer spec

Component `SplatViewer` (client only). Props: `places package` or a single `url`, `mode`, `author`, `debug`.

**PlayCanvas hints** (verify against the engine docs, "Using the Engine API" for splats, as APIs change between versions):
- Create an `Application` on a canvas with mouse and touch devices, fill the window, call `start()`.
- Camera orbit controls: copy `node_modules/playcanvas/scripts/esm/camera-controls.mjs` to `public/vendor/` with an npm `postinstall` script, load it as a `script` asset from `/vendor/camera-controls.mjs` (not from a CDN, so offline mode works), then `camera.script.create('cameraControls')`.
- A splat is an `Asset` of type `gsplat` pointing at a `.sog` file, shown by an entity with a `gsplat` component.
- To measure download speed, `fetch` the file, create a `Blob`, then use an object URL for the asset with a `filename` ending in `.sog`. If the engine rejects the blob URL, load by URL directly and measure with the Resource Timing API instead.
- Apply `orientation_euler_deg` to the splat entity.
- Hotspot buttons are HTML elements over the canvas. Each frame, project the 3D position with the camera component's `worldToScreen`, hide the button when the point is behind the camera (`z <= 0`).
- Author mode needs the orbit pivot. In `camera-controls` this is usually `focusPoint`; check the property name in the script source (log `camera.script.cameraControls` in the console).

**Adaptive loading algorithm**
```text
modes: adaptive (default) | r3only (largest rung only) | rN (a specific rung, for tests)
BUDGET_SEC = 8 (query param ?budget=)
deviceGB = navigator.deviceMemory or 4
1. download rung[0]; record seconds and bytes
2. show it; record firstFrameMs (two animation frames after adding the entity)
3. bytesPerSec = bytes / seconds
4. choose the LARGEST rung where rung.bytes / bytesPerSec <= BUDGET_SEC
   and rung.min_device_memory_gb <= deviceGB (default to rung[0])
5. if the chosen rung is not rung[0]: download it, show it, then destroy the old entity
6. save window.__metrics = {firstFrameMs, fullQualityMs, bandwidthMbps, finalRung, deviceGB}
   and console.log("METRICS", JSON.stringify(...))
?debug=1 shows these values in a small overlay.
```
Handle errors: if upgrading fails, keep the current rung and show a small message.

**Narration panel:** tapping a hotspot opens a bottom sheet with the title, an `<audio>` player (hide if there is no `audio_url`), a language switch if several languages exist, each claim as text with a coloured badge (Documented, Oral tradition, Unverified) and its source titles, and "Reviewed by <name>".

## 8. Worker spec (`worker/worker.py`)

Loop forever, sleeping `POLL_SECONDS`:

1. **Process uploads.** List places. For each with `status: uploaded` (or `processing` with `started_at` older than 30 minutes):
   - Set `status: processing`, `started_at`, `worker_id`.
   - Download `raw/scan.ply` to a temp folder. Check the header begins with `ply` and has `element vertex`.
   - Read splat count and SH degree with `plyfile` (count `f_rest_*` properties: 0 means degree 0, 9 means 1, 24 means 2, 45 means 3).
   - Build rungs with the settings below via `subprocess.run([...], check=True)`.
   - Upload every `.sog` and `manifest.json` to `pkg/`, then set `status: ready` and `ready_at`.
   - On any exception: `status: failed`, `error` (short text), print the traceback, continue with the next place.
2. **Make audio.** For each `ready` place, for each approved narration file with no mp3 at `content/audio/<hid>.<lang>.mp3`: build text by joining claims, each prefixed by its label ("Documented: ", "According to oral tradition: ", "Unverified: "), make the mp3 with gTTS using the narration's language code (for example `en`, `hi`, `kn`), upload it.

**Rung settings (starting values, tune from measurements)**

| Rung | Keep | SH degree | min_device_memory_gb |
| --- | --- | --- | --- |
| r0 | 10% | 0 | 1 |
| r1 | 25% | 1 | 2 |
| r2 | 50% | 2 | 4 |
| r3 | 100% | 3 | 6 |

Command shape (confirm the exact flags with `splat-transform --help` for the installed version):
```text
splat-transform [-g cpu] -w <input.ply> [--decimate <N splats>] --filter-harmonics <sh> <output.sog>
```
- `SH degree used = min(rung SH, source SH)`.
- `N = int(total_splats * keep)`. Skip `--decimate` for r3.
- Skip any rung whose output file is not strictly larger than the previous rung's, and log a warning. The manifest then has fewer rungs.
- Record the `splat-transform --version` output and the SHA-256 of the PLY in the manifest.
- Print one line per step with timings. SOG output with SH bands can be slow on CPU (several times slower than on a GPU).

## 9. Security and privacy rules

- The bucket stays private. All downloads and uploads use presigned links.
- Only the server holds AWS keys. No keys in browser code.
- Uploads require `UPLOAD_CODE`, the size cap, and the consent checkbox. Admin actions require `ADMIN_TOKEN`.
- Raw uploads are never modified. Delete removes everything for a place and verifies it.
- Do not store anything about visitors. The location of a place is stored, the location of a visitor is used only for the search and never saved.
- Record the licences of every dependency in `docs/decisions.md`.

## 10. Phase prompts

Paste the rules from section 0 first, then one prompt.

### Phase 3: S3 connection check
```text
Read SPEC.md sections 2, 3 and 4. Implement Phase 3 only:
1. Create .env.example listing every variable from section 3 with placeholder values.
2. Create src/lib/env.ts that reads and validates the variables and throws a clear error naming any missing one.
3. Create src/lib/s3.ts exporting a configured S3Client and helpers: getJson(key), putJson(key, obj), headObject(key), listPrefixes(prefix), deletePrefix(prefix) (paginated, batch delete).
4. Create GET /api/health as described in section 5.
Do nothing else. Tell me the commands to run and what I should see.
```
**Done when:** `/api/health` returns `ok: true`.

### Phase 4: Viewer first
```text
Read SPEC.md section 7. Implement Phase 4 only.
- Install the playcanvas package. Add an npm postinstall script that copies node_modules/playcanvas/scripts/esm/camera-controls.mjs into public/vendor/ (create the folder if needed).
- Create src/components/SplatViewer.tsx as a client-only component (dynamic import, SSR disabled) that fills the screen with a canvas, loads ONE .sog file from a url prop, enables orbit, pan and zoom with mouse and touch, applies an orientation_euler_deg prop, and shows the load time in milliseconds in a small overlay.
- Create the page /demo. By default it loads https://developer.playcanvas.com/assets/toy-cat.sog. If the query parameter url is present (for example ?url=/demo/r3.sog) it loads that instead.
Do not add adaptive loading yet. Tell me how to test on my phone.
```
**Done when:** the sample cat and your own converted scan both orbit on laptop and phone.

### Phase 5A: Places API
```text
Read SPEC.md sections 3, 4 and 5. Implement Phase 5A only: the server API, no UI.
Endpoints to implement now: GET /api/places, GET /api/places/nearby, POST /api/places, POST /api/places/{id}/complete, GET /api/places/{id}.
- Use the helpers from src/lib/s3.ts. Put place logic in src/lib/places.ts (haversine distance, id generation, in-memory 30 s cache with invalidation, status transitions).
- Use createPresignedPost with the content-length-range condition and a 15 minute expiry.
- Check x-upload-code with a constant-time comparison.
- Return 409 with the existing place when a duplicate exists within DUPLICATE_RADIUS_M.
- Add unit tests for the haversine function and the duplicate check.
- Write docs/api-tests.md with curl commands for every endpoint, including how to upload a small file with the returned presigned fields.
Do not build UI.
```
**Done when:** the curl steps create a place, upload a file to S3, complete it, and find it with `nearby`; a second create at the same coordinates returns 409.

### Phase 5B: Screens for the scan flow
```text
Read SPEC.md sections 1 and 6. Implement Phase 5B only: the home page, the scan wizard and the place status page, using the existing API.
- / : the "Find or scan this place" flow with all four cases from Flow A, plus the browse list.
- /scan : the four-step wizard from Flow B. Upload with XMLHttpRequest to the presigned URL, with a progress bar. After the upload finishes call /complete, then redirect to /p/<id>. Save the id in localStorage under "myScans".
- /p/[id] : poll GET /api/places/{id} every 5 s and show a status stepper (Uploaded, Processing, Ready). When ready, show a placeholder "Ready" message (the viewer comes in Phase 8).
- Mobile-first with Tailwind. Plain language, large buttons, clear error messages for denied location, network failure, wrong upload code, 409 duplicate, and oversize file.
Do not change the API.
```
**Done when:** you can go from the home page to an uploaded scan, and a second scan at the same place shows the existing one.

### Phase 7: Worker
```text
Read SPEC.md sections 3, 4 and 8. Implement Phase 7 only: create the folder worker/ with worker.py, requirements.txt (boto3, plyfile, gTTS, python-dotenv), .env.example and a README.md with setup steps for Windows and macOS/Linux.
- Implement both duties from section 8 (process uploads, make audio) as separate functions.
- Read config from worker/.env. SPLAT_CPU=1 adds "-g cpu" to the splat-transform commands.
- Print one clear log line per step with timings. Never print secrets.
- Add a "--once" flag that processes whatever is waiting and then exits, for testing.
- Add instructions in the README for forcing a place back to status "uploaded" for re-testing.
Do not change the web app.
```
**Done when:** a place at `uploaded` becomes `ready` and `pkg/` holds a manifest and rungs with strictly increasing sizes.

### Phase 8: Viewer from S3
```text
Read SPEC.md sections 5, 6 and 7. Implement Phase 8 only.
- Implement GET /api/places/{id}/package.
- Upgrade SplatViewer to the adaptive loading algorithm in section 7, with modes adaptive, r3only and rN, the ?debug=1 overlay and window.__metrics.
- Use it on /p/[id] when the place is ready. Show hotspot buttons (from the package) and the narration bottom sheet.
- Handle errors: expired link (reload the package once), failed upgrade (keep the current rung).
Do not build admin screens yet.
```
**Done when:** a ready place shows a coarse scene first, then sharpens; `?mode=r3only` is slower to first picture on a throttled network.

### Phase 9: Admin
```text
Read SPEC.md sections 4, 5 and 6. Implement Phase 9 only.
- Implement the admin endpoints (meta PATCH, hotspots PUT, sources PUT, narration PUT, DELETE) with the shared narration validation function in src/lib/narration.ts, with unit tests that cover each rule.
- Build /admin (login with ADMIN_TOKEN stored in sessionStorage, list, delete with confirmation) and /admin/[id].
- /admin/[id]: the viewer in author mode (crosshair at screen centre, "Add hotspot here" using the orbit pivot, label input, delete and rename hotspot), orientation preset buttons (rotate 180 degrees around X, Y or Z, reset) that save to meta, a sources editor, and a narration editor (claims with text, label dropdown, source multi-select; reviewer field; Save draft; Approve, which shows the validation errors on failure).
- Deleting a place must verify that no objects remain under its prefix.
Keep the UI simple and clear for a non-expert user.
```
**Done when:** you can orient a scene, place hotspots, approve narration, see bad narration blocked, and delete a place with nothing left in S3.

### Phase 10: Offline and metrics
```text
Read SPEC.md sections 7 and 9. Implement Phase 10 only.
- Add public/sw.js and register it. It handles a "save-offline" message listing URLs, stores them in a cache, and serves cache-first. Because presigned S3 links change with each request, match cached SOG and audio files with ignoreSearch: true.
- Add a "Save for offline" button on /p/[id]. It collects the app's own same-origin resources, the package API response, every rung and every audio file, sends them to the service worker, and shows progress and success.
- When the network is unavailable, /p/[id] must load its package from the cache (store the package JSON when it is fetched).
- Handle audio Range requests correctly in the service worker, or load audio through fetch into a blob URL.
- Add a /metrics page that shows the last 20 saved window.__metrics values from localStorage as a table with a "Download CSV" button.
- Update README.md with the full run instructions.
```
**Done when:** with airplane mode on, a saved place opens with scene, hotspots and audio.

## 11. Acceptance tests (run before the demo)

| ID | Test | Pass |
| --- | --- | --- |
| T1 | New place end to end | Upload from `/scan`, worker finishes, place shows Ready and opens in 3D |
| T2 | Duplicate guard | A second scan within 30 m returns the existing place, no new folder in S3 |
| T3 | Retrieval by location | Opening the home page near a ready place shows it without any upload |
| T4 | Ladder | At least two rungs exist, sizes strictly increase |
| T5 | Adaptive delivery | On throttled 4G and 3G profiles, time to first picture beats `?mode=r3only` (5 runs each, mid-range phone) |
| T6 | Narration integrity | Approving a narration with a missing label, unknown source or no reviewer is blocked |
| T7 | Offline | After "Save for offline", airplane mode, reload: scene, hotspots and audio work |
| T8 | Deletion | After delete, listing `places/<id>/` returns nothing |
| T9 | Worker off | An upload waits as Processing and completes after the worker starts |
| T10 | Demo independence | The demo works with the laptop worker stopped (places already Ready) |

## 12. Out of scope (do not build)

Native apps, in-app scanning and GPU reconstruction, user accounts, payments, spatial chunking, claim-verification models, real-time anything. If the team later adds in-app video scanning, add a `video` upload type and a GPU worker that produces the same `raw` to `pkg` result, so the viewer and API stay unchanged.