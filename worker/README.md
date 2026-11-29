# Atlas Lite worker

The worker builds GLB models from photos or video, processes uploaded PLY
files into a SOG quality ladder, and creates audio for approved narration. It runs locally on the developer's machine and
uses the same private S3 bucket as the web app.

## Prerequisites

- Python 3.10 to 3.12 (3.12 recommended for the worker dependencies)
- For existing PLY uploads, Node.js and the `splat-transform` CLI:

```text
npm install -g @playcanvas/splat-transform
splat-transform --help
```

The worker expects the CLI flags documented in `SPEC.md`. Confirm the installed
version supports `-w`, `--decimate`, and `--filter-harmonics` before processing
real uploads.

## Windows PowerShell

From the repository root:

```powershell
cd worker
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
notepad .env
python worker.py --once
python worker.py
```

If the `py` launcher is unavailable, use `python -m venv .venv` instead.
PowerShell may require:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

## macOS/Linux

From the repository root:

```bash
cd worker
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
$EDITOR .env
python worker.py --once
python worker.py
```

## How processing works

`--once` scans S3 once. Uploaded places are marked `processing`, converted into
strictly increasing SOG rungs, and then marked `ready`. A processing job older
than 30 minutes is eligible for retry. Any failure marks the place `failed`
with a short error in `meta.json`, then the worker continues with other places.
Approved narration files are converted to MP3 only when their audio file does
not already exist.

For re-testing, edit the place's `places/<id>/meta.json` in S3 and set:

```json
{
  "status": "uploaded",
  "error": null
}
```

Ensure `places/<id>/raw/scan.ply` is still present, then run:

```text
python worker.py --once
```

The worker never modifies the raw PLY or authored hotspot, source, and
narration JSON files. It only adds generated package files and narration audio.

## Object reconstruction

Open `/reconstruct` with the web app and worker running against the same S3
bucket. Enter the configured upload code and select 3 to 20 JPG or PNG photos or
one MP4, MOV, M4V, or WebM video. The browser uploads the original video,
and the worker extracts up to 20 JPEG frames using FFmpeg. The bucket CORS rules must allow
`POST` and `GET` from the web app's origin.

Capture a still, textured object from overlapping angles. A set of 15 to 20
sharp photos or a steady video moving slowly around the object gives COLMAP
more views to match. The worker runs CPU feature matching and reconstruction
with PyCOLMAP, then uses Open3D ball pivoting to export a vertex-colored GLB
mesh. No COLMAP executable or GPU is needed. Coverage and mesh quality depend
on the capture. The status page shows the result and offers a GLB download.

Existing photo jobs keep using their uploaded photos. To reprocess a specific
old photo job, set its status to `uploaded`, preserving the rest of its metadata
and all raw images, and run the worker once.
