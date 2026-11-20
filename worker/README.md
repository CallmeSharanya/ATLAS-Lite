# Atlas Lite worker

The worker processes uploaded PLY files into a SOG quality ladder and creates
audio for approved narration. It runs locally on the developer's machine and
uses the same private S3 bucket as the web app.

## Prerequisites

- Python 3.10 or newer
- Node.js and the `splat-transform` CLI:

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
