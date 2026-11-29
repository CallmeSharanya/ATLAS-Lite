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

Tested with splat-transform v3.12.0. That version only allows `--decimate` as
the last action with a `.ply` output, so the worker decimates to a temporary
PLY and converts it to SOG in a second call.

`SPLAT_CPU=1` works without a GPU but is slow: with full colour detail (SH
degree 3), r3 took about 6 minutes for a 20,000-splat test file. Real scans
have hundreds of thousands of splats, so keep `SPLAT_CPU=0` (GPU) when you can.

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
and the worker extracts up to 60 JPEG frames using FFmpeg and drops near-duplicates. The bucket CORS rules must allow
`POST` and `GET` from the web app's origin.

Capture a still, textured object from overlapping angles. A set of 15 to 20
sharp photos or a steady video moving slowly around the object gives COLMAP
more views to match. The worker runs CPU feature matching and reconstruction
with PyCOLMAP, then compares overlapping views with OpenCV to estimate surface
depth. It keeps depth samples supported by multiple image pairs and uses Open3D
to build a vertex-colored GLB mesh. Dense jobs use screened Poisson to bridge
small holes, then trim geometry far from measured points. Jobs with too little consistent depth use
the matched feature points for a lower-detail model. No COLMAP executable or GPU is needed. Coverage and mesh quality depend
on the capture. For object captures with enough angles, the worker also runs local IS-Net
foreground segmentation and builds a continuous outer surface from overlapping
silhouettes. It uses stereo reconstruction when silhouettes provide insufficient
coverage. The first object job downloads verified model weights into
`worker/.models` (override with `ATLAS_MODEL_DIR`). Frames are processed locally.
The status page shows the result and offers a GLB download.

Existing photo jobs keep using their uploaded photos. To reprocess a specific
old photo or video job, set its status to `uploaded`, preserving the rest of its metadata
and the original upload, and run the worker once.

## Inside views

Choose **Inside view** on `/reconstruct` and upload a video filmed while
turning slowly from one spot. Finish facing the starting direction for a
complete horizontal sweep. The worker stitches overlapping frames onto a
sphere, and the viewer lets you turn from the original filming position.
Missing directions remain blank. To convert an older walkthrough, open its
model page and rebuild it with the existing video.

## Adding views to a model

Open a finished photo or video model, choose a side, and upload one to five
overlapping JPG or PNG photos. Each update uses the original capture, previously
accepted photos, and the new batch. The current GLB stays available until the
worker publishes the replacement. When the new photos cannot be matched, the
worker keeps the current model and reports the problem on its status page.

Use **Rebuild with existing photos or video** to run the current reconstruction
on a finished model while keeping its link and accepted photos.
