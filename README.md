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
| `/admin` | Log in with `ADMIN_TOKEN`, list and delete places |
| `/admin/<id>` | Orientation, hotspots (author mode), sources and narration editor |
| `/metrics` | Last 20 viewer loads on this device, with CSV download |
| `/demo` | Viewer test with one `.sog` file (`?url=…`) |

Viewer query parameters on `/p/<id>`:

- `?mode=adaptive` (default), `?mode=r3only` (largest rung only), `?mode=r0` … `r3` (one rung)
- `?budget=8` download time budget in seconds for the upgrade
- `?debug=1` shows first-frame time, full-quality time, bandwidth and rung

## 6. Typical run

1. Scan a place with Scaniverse, export PLY, upload it at `/scan`.
2. Run the worker. The place goes Uploaded → Processing → Ready.
3. At `/admin/<id>`: fix the orientation, add sources, place hotspots, write
   narration and approve it. Run the worker again to make the audio.
4. Open `/p/<id>`, tap a hotspot, then "Save for offline".

## 7. Acceptance tests (SPEC section 11)

For **T5** (adaptive delivery): in Chrome DevTools on the phone (USB
debugging), throttle to "Fast 4G" and then "Slow 3G". Load `/p/<id>` and
`/p/<id>?mode=r3only` five times each, then download the CSV from `/metrics`
and compare `firstFrameMs`.

For **T7** (offline): use the production build or the deployed site, open a
place, tap "Save for offline", turn on airplane mode and reload.
