# Atlas Lite

Mobile-first website for 3D Gaussian-splat heritage scenes. Scans made with
the free Scaniverse app (exported as PLY) are uploaded to S3, turned into a
4-level quality ladder (SOG files) by a Python worker, and viewed in the
browser with adaptive loading, hotspots, evidence-labelled narration and an
offline mode. See `SPEC.md` for the full specification.

## 1. Requirements

- Node.js 20 or newer
- Python 3.10 or newer (for the worker)
- An AWS account with one **private** S3 bucket and an IAM user that can
  read, write, list and delete in it

## 2. S3 bucket CORS

The browser uploads straight to S3 and the viewer downloads the SOG and audio
files with `fetch`, so the bucket needs a CORS rule. In the S3 console, open
the bucket, Permissions, Cross-origin resource sharing (CORS), and paste
(add your deployed site's address next to localhost):

```json
[
  {
    "AllowedOrigins": ["http://localhost:3000", "https://your-site.vercel.app"],
    "AllowedMethods": ["GET", "HEAD", "POST"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["Content-Length", "ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

## 3. Web app

```text
npm install
copy .env.example .env.local      (macOS/Linux: cp .env.example .env.local)
```

Fill in `.env.local` (AWS keys, bucket, `UPLOAD_CODE`, `ADMIN_TOKEN`), then:

```text
npm run dev
```

Open http://localhost:3000/api/health. It should show `"ok": true`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on port 3000 |
| `npm test` | Unit tests (distance helpers and narration rules) |
| `npm run build` then `npm start` | Production build; use this to test offline mode |

To open the site on a phone on the same Wi-Fi, run `npm run dev -- -H 0.0.0.0`
and visit `http://<laptop-ip>:3000`. Location and offline mode need HTTPS on
phones, so test those on the deployed (Vercel) site.

## 4. Worker

See `worker/README.md`. In short: install `splat-transform`
(`npm install -g @playcanvas/splat-transform`), create `worker/.env`, and run
`python worker.py`. It turns uploaded scans into `pkg/r0.sog … r3.sog` and
makes MP3 audio for approved narration.

## 5. Pages

| Page | Purpose |
| --- | --- |
| `/` | Find a scanned place near you, or browse all places |
| `/scan` | Upload a Scaniverse PLY (needs the upload code) |
| `/p/<id>` | Status while processing, then the 3D viewer with hotspots, narration and "Save for offline" |
| `/admin` | Log in with `ADMIN_TOKEN`, list, delete and restore places |
| `/admin/storage` | Storage dashboard: per-level tiering, cost, protection settings, audit chain |
| `/admin/<id>` | Orientation, hotspots (author mode), sources and narration editor |
| `/metrics` | Last 20 viewer loads on this device, with CSV download |
| `/demo` | Viewer test with one `.sog` file (`?url=…`) |

Viewer query parameters on `/p/<id>`:

- `?mode=adaptive` (default), `?mode=r3only` (largest rung only), `?mode=r0` … `r3` (one rung)
- `?budget=8` download time budget in seconds for the upgrade
- `?debug=1` shows first-frame time, full-quality time, bandwidth and rung

## 6. Source tools in the narration editor

Gemini drafts the content and the admin approves it. Nothing Gemini produces
is saved or shown to visitors until a person accepts it.

| Tool | Where | What it does | Needs |
| --- | --- | --- | --- |
| **Suggest hotspots** | Hotspots tab | Gemini lists features worth a hotspot. Put the crosshair on each one in the scan and press Place here (a text model cannot see the 3D scan, so it cannot place them itself) | `GEMINI_API_KEY` |
| **Draft narration** | Narration tab | Gemini writes 2 to 5 claims for the hotspot in the chosen language and proposes source links. The server opens every link and keeps only pages that exist and mention the place; the rest are dropped and their claims stay unverified. Read the claims and press Add on the links that really support them | `GEMINI_API_KEY` |
| **Add from link** | Sources tab, and under each claim | Paste a page you have checked; the app reads its title and saves it as a source | nothing |
| **Find sources** | Under each claim | Gemini searches Google for the claim and shows a short answer with links. Shown only to you and **never saved**: open the pages, and add the good ones with Add from link | `GEMINI_API_KEY` |
| **Suggest labels and sources** | Below the claims | Gemini matches each claim to sources **already in your saved list** and suggests a label. Unknown source ids are dropped, so it cannot invent a citation. Nothing changes until you press Apply | `GEMINI_API_KEY` |

To turn on the Gemini tools, create a key in Google AI Studio, add
`GEMINI_API_KEY=...` to `.env.local` and restart `npm run dev`. The model is
set by `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).

Good places to find sources for Indian heritage sites: the Archaeological
Survey of India and state archaeology departments, district and state
gazetteers, inscription volumes such as Epigraphia Carnatica (archive.org),
INTACH, Google Scholar and Shodhganga (theses). Use Wikipedia only to find
the original references. Record talks with priests, caretakers and locals as
`interview` sources for oral-tradition claims.

## 7. Storage management

Atlas Lite treats each place as a multi-level information asset and manages
it at that level. The dashboard at `/admin/storage` shows all of it live.

| Feature | What it does | Where |
| --- | --- | --- |
| **Per-level tiering** | Each quality level is placed in its own S3 storage class by how often viewers actually download it: the first level (everyone loads it) stays in Standard, levels nobody used in the window move to Standard-IA, and the original scan is archived in Glacier Instant Retrieval after processing. Files under 128 KiB stay in Standard, since colder classes bill them as 128 KiB | Worker (`storage_ops.py`), `POST /api/places/<id>/access` |
| **End-to-end integrity** | The browser computes the scan's SHA-256; S3 rejects the upload if the bytes differ (`BadDigest`); the server and then the worker check it again | `/scan`, `places.ts`, worker |
| **Hash-chained audit log** | Every upload, edit, approval, deletion, restore and tier change adds a record holding the hash of the record before it, so editing or removing any record breaks the chain. Records are created with conditional writes (no forks between web app and worker) and locked write-once with S3 Object Lock | `audit/`, `auditCore.ts`, `storage_ops.py` |
| **Backup and restore** | With versioning, Delete keeps earlier versions; Restore brings a place back; Delete permanently removes every version | `/admin` → Recently deleted |
| **Replication** | Places are copied live to a replica bucket (S3 Same-Region Replication; cross-region works the same way); the dashboard shows each object's replication status | AWS console |

These features need bucket versioning, Object Lock, a replication rule,
lifecycle rules and matching IAM permissions, set up in the AWS console; the
dashboard shows which are active. The worker's tiering settings are in
`worker/.env` (`TIER_WINDOW_DAYS`, `TIER_MIN_HITS`, `TIER_RAW_AFTER_DAYS`).

Run the worker's unit tests with `cd worker && python -m unittest test_storage_ops`.

## 8. Typical run

1. Scan a place with Scaniverse, export PLY, upload it at `/scan`.
2. Run the worker. The place goes Uploaded → Processing → Ready.
3. At `/admin/<id>`: fix the orientation, place hotspots, write narration,
   find and add sources (section 6), and approve it. Run the worker again to make the audio.
4. Open `/p/<id>`, tap a hotspot, then "Save for offline".

## 9. Acceptance tests (SPEC section 11)

For **T5** (adaptive delivery): in Chrome DevTools on the phone (USB
debugging), throttle to "Fast 4G" and then "Slow 3G". Load `/p/<id>` and
`/p/<id>?mode=r3only` five times each, then download the CSV from `/metrics`
and compare `firstFrameMs`.

For **T7** (offline): use the production build or the deployed site, open a
place, tap "Save for offline", turn on airplane mode and reload.

## Stories on generated models and panoramas

Open a finished Object or Inside view result and select **Add a story**.
Pick a spot, choose a claim label, and type the story or record up to one
minute. A documented label requires a public source link. The label is
chosen by the contributor. Publishing uses the existing upload code.
Anyone with the result link can open a story and listen. Typed stories
use the browser's read-aloud feature where available.

The app stores story JSON and voice recordings under
`places/<id>/content/stories/` in the existing S3 bucket. The web app
uses `s3:ListBucket` on the bucket and `s3:GetObject` and
`s3:PutObject` on these objects. The browser sends requests to the app,
so this feature requires no additional S3 CORS rule or public bucket
access. Microphone recording needs HTTPS or localhost.
