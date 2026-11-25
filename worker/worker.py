"""Atlas Lite upload processor and narration audio worker."""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import os
import platform
import re
import shutil
import socket
import subprocess
import tempfile
import time
import traceback
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

import boto3
from dotenv import load_dotenv
from gtts import gTTS
import numpy as np
from plyfile import PlyData

import storage_ops as ops

logger = logging.getLogger("atlas-worker")

RUNG_SETTINGS = (
    ("r0", 0.10, 0, 1),
    ("r1", 0.25, 1, 2),
    ("r2", 0.50, 2, 4),
    ("r3", 1.00, 3, 6),
)


def splat_transform_command() -> str:
    """Full path of the splat-transform CLI.

    On Windows npm installs it as splat-transform.cmd, which subprocess cannot
    find by its bare name, so resolve it through PATH (and PATHEXT) first.
    """
    found = shutil.which("splat-transform")
    if not found:
        raise RuntimeError(
            "splat-transform was not found on PATH. Install it with: "
            "npm install -g @playcanvas/splat-transform"
        )
    return found


NARRATION_RE = re.compile(r"^places/([^/]+)/content/narration/([^/.]+)\.([^/.]+)\.json$")


@dataclass(frozen=True)
class Config:
    region: str
    access_key_id: str
    secret_access_key: str
    bucket: str
    splat_cpu: bool
    poll_seconds: int
    audit_lock_days: int
    tier_window_days: float
    tier_min_hits: int
    tier_raw_after_days: float
    tier_every_minutes: float


def load_config() -> Config:
    load_dotenv(Path(__file__).with_name(".env"))
    required = ("AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "S3_BUCKET")
    missing = [name for name in required if not os.getenv(name, "").strip()]
    if missing:
        raise RuntimeError(
            f"Missing required worker environment variable(s): {', '.join(missing)}"
        )
    return Config(
        region=os.environ["AWS_REGION"].strip(),
        access_key_id=os.environ["AWS_ACCESS_KEY_ID"].strip(),
        secret_access_key=os.environ["AWS_SECRET_ACCESS_KEY"].strip(),
        bucket=os.environ["S3_BUCKET"].strip(),
        splat_cpu=os.getenv("SPLAT_CPU", "0").strip() == "1",
        poll_seconds=max(1, int(os.getenv("POLL_SECONDS", "15"))),
        audit_lock_days=max(0, int(os.getenv("AUDIT_LOCK_DAYS", "30"))),
        tier_window_days=max(0.0, float(os.getenv("TIER_WINDOW_DAYS", "30"))),
        tier_min_hits=max(1, int(os.getenv("TIER_MIN_HITS", "1"))),
        tier_raw_after_days=max(0.0, float(os.getenv("TIER_RAW_AFTER_DAYS", "1"))),
        tier_every_minutes=max(0.0, float(os.getenv("TIER_EVERY_MINUTES", "60"))),
    )


class Worker:
    def __init__(self, config: Config) -> None:
        self.config = config
        self.s3 = boto3.client(
            "s3",
            region_name=config.region,
            aws_access_key_id=config.access_key_id,
            aws_secret_access_key=config.secret_access_key,
        )
        self.worker_id = f"{socket.gethostname()}-{os.getpid()}"
        self.last_tiering: datetime | None = None

    def audit(self, action: str, place_id: str | None, details: dict[str, Any]) -> None:
        ops.append_audit(self.s3, self.config.bucket, action, place_id, details, self.config.audit_lock_days)

    def iter_prefixes(self, prefix: str) -> Iterator[str]:
        paginator = self.s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(
            Bucket=self.config.bucket, Prefix=prefix, Delimiter="/"
        ):
            for common_prefix in page.get("CommonPrefixes", []):
                if common_prefix.get("Prefix"):
                    yield common_prefix["Prefix"]

    def iter_keys(self, prefix: str) -> Iterator[str]:
        paginator = self.s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.config.bucket, Prefix=prefix):
            for item in page.get("Contents", []):
                if item.get("Key"):
                    yield item["Key"]

    def get_json(self, key: str) -> dict[str, Any] | list[Any] | None:
        try:
            response = self.s3.get_object(Bucket=self.config.bucket, Key=key)
        except self.s3.exceptions.NoSuchKey:
            return None
        body = response["Body"].read()
        return json.loads(body.decode("utf-8"))

    def put_json(self, key: str, value: Any) -> None:
        self.s3.put_object(
            Bucket=self.config.bucket,
            Key=key,
            Body=json.dumps(value, indent=2).encode("utf-8"),
            ContentType="application/json",
        )

    def place_records(self) -> Iterator[tuple[str, dict[str, Any]]]:
        for prefix in self.iter_prefixes("places/"):
            place_id = prefix.rstrip("/").split("/")[-1]
            meta = self.get_json(f"{prefix}meta.json")
            if isinstance(meta, dict):
                yield place_id, meta

    def update_status(
        self, place_id: str, meta: dict[str, Any], status: str, **fields: Any
    ) -> dict[str, Any]:
        updated = {**meta, "status": status, **fields}
        self.put_json(f"places/{place_id}/meta.json", updated)
        return updated

    def process_pending_uploads(self) -> None:
        for place_id, meta in self.place_records():
            if not self.should_process(meta):
                continue
            logger.info("place=%s step=processing status=%s", place_id, meta.get("status"))
            try:
                self.process_place(place_id, meta)
            except Exception as error:
                message = str(error).strip().replace("\n", " ")[:500] or "Unknown worker error"
                logger.error("place=%s step=failed error=%s", place_id, message)
                self.update_status(
                    place_id,
                    meta,
                    "failed",
                    error=message,
                    failed_at=utc_now(),
                )
                self.audit("place.failed", place_id, {"error": message[:200]})
                traceback.print_exc()

    def should_process(self, meta: dict[str, Any]) -> bool:
        status = meta.get("status")
        if status == "uploaded":
            return True
        if status != "processing":
            return False
        started = parse_timestamp(meta.get("started_at"))
        return started is not None and started < datetime.now(timezone.utc) - timedelta(minutes=30)

    def process_place(self, place_id: str, meta: dict[str, Any]) -> None:
        processing = self.update_status(
            place_id,
            meta,
            "processing",
            started_at=utc_now(),
            worker_id=self.worker_id,
            error=None,
        )
        del processing
        with tempfile.TemporaryDirectory(prefix=f"atlas-{place_id}-") as folder:
            root = Path(folder)
            ply_path = root / "scan.ply"
            self.s3.download_file(
                self.config.bucket, f"places/{place_id}/raw/scan.ply", str(ply_path)
            )
            validate_ply_header(ply_path)
            total_splats, source_sh_degree, start_view = read_ply_info(ply_path)
            ply_sha256 = sha256_file(ply_path)
            # Second integrity check: the file the worker received must match the
            # SHA-256 the uploader's browser computed (S3 already checked it on upload).
            expected = meta.get("upload_sha256")
            if expected and expected != ply_sha256:
                self.audit("integrity.failed", place_id, {"expected": expected, "actual": ply_sha256})
                raise ValueError("Integrity check failed: the stored scan does not match the uploaded file's checksum")
            tooling_version = get_transform_version()
            rung_records = self.build_rungs(
                ply_path, root, total_splats, source_sh_degree
            )
            manifest = {
                "schema": 1,
                "place_id": place_id,
                "source": {
                    "tool": "scaniverse",
                    "ply_sha256": ply_sha256,
                    "splats": total_splats,
                    "sh_degree": source_sh_degree,
                },
                "tooling": {
                    "splat_transform": tooling_version,
                    "python": platform.python_version(),
                },
                "rungs": rung_records,
                "view": start_view,
                "built_at": utc_now(),
            }
            for record in rung_records:
                self.s3.upload_file(
                    str(root / record["file"]),
                    self.config.bucket,
                    f"places/{place_id}/pkg/{record['file']}",
                )
            self.put_json(f"places/{place_id}/pkg/manifest.json", manifest)
            self.update_status(
                place_id,
                meta,
                "ready",
                ready_at=utc_now(),
                error=None,
            )
            logger.info("place=%s step=ready rungs=%s", place_id, len(rung_records))
            self.audit(
                "place.processed",
                place_id,
                {
                    "rungs": [record["id"] for record in rung_records],
                    "bytes": [record["bytes"] for record in rung_records],
                    "splats": total_splats,
                    "raw_sha256": ply_sha256,
                    "integrity": "verified" if expected else "unverified",
                },
            )

    def build_rungs(
        self, ply_path: Path, work_dir: Path, total_splats: int, source_sh_degree: int
    ) -> list[dict[str, Any]]:
        records: list[dict[str, Any]] = []
        previous_size = 0
        base = [splat_transform_command()]
        if self.config.splat_cpu:
            base.extend(["-g", "cpu"])
        # SOG version 2: splat-transform 3.x writes version 3 by default, which the
        # PlayCanvas engine used by the viewer (2.23) renders as a grey blob.
        base.extend(["-w", "--sog-version", "2"])
        for rung_id, keep, requested_sh, min_memory in RUNG_SETTINGS:
            output = work_dir / f"{rung_id}.sog"
            sh_degree = str(min(requested_sh, source_sh_degree))
            started = time.monotonic()
            logger.info("step=transform rung=%s", rung_id)
            if rung_id == "r3":
                subprocess.run(
                    [*base, str(ply_path), "--filter-harmonics", sh_degree, str(output)],
                    check=True,
                )
            else:
                # splat-transform (v3.12) only allows --decimate as the final action
                # with a .ply output, so decimate to a temporary PLY, then convert it.
                decimated = work_dir / f"{rung_id}.decimated.ply"
                try:
                    subprocess.run(
                        [
                            *base,
                            str(ply_path),
                            "--filter-harmonics",
                            sh_degree,
                            "--decimate",
                            str(max(1, int(total_splats * keep))),
                            str(decimated),
                        ],
                        check=True,
                    )
                    subprocess.run([*base, str(decimated), str(output)], check=True)
                except subprocess.CalledProcessError:
                    # Some scans cannot be reduced this far (splat-transform stops on
                    # degenerate point clouds). Skip this rung; the full rung still
                    # gets built and the manifest simply has fewer rungs.
                    logger.warning("step=skip rung=%s reason=decimation_failed", rung_id)
                    continue
                finally:
                    decimated.unlink(missing_ok=True)
            elapsed = time.monotonic() - started
            size = output.stat().st_size
            if size <= previous_size:
                logger.warning(
                    "step=skip rung=%s bytes=%s previous_bytes=%s",
                    rung_id,
                    size,
                    previous_size,
                )
                continue
            previous_size = size
            records.append(
                {
                    "id": rung_id,
                    "file": f"{rung_id}.sog",
                    "bytes": size,
                    "splats": total_splats if rung_id == "r3" else max(1, int(total_splats * keep)),
                    "sh_degree": min(requested_sh, source_sh_degree),
                    "min_device_memory_gb": min_memory,
                }
            )
            logger.info("step=transform_done rung=%s bytes=%s seconds=%.2f", rung_id, size, elapsed)
        if not records:
            raise RuntimeError("splat-transform produced no usable SOG rungs")
        return records

    def make_audio(self) -> None:
        for place_id, meta in self.place_records():
            if meta.get("status") != "ready":
                continue
            for key in self.iter_keys(f"places/{place_id}/content/narration/"):
                match = NARRATION_RE.match(key)
                if not match:
                    continue
                _, hotspot_id, language = match.groups()
                narration = self.get_json(key)
                if not isinstance(narration, dict) or narration.get("status") != "approved":
                    continue
                audio_key = f"places/{place_id}/content/audio/{hotspot_id}.{language}.mp3"
                if object_exists(self.s3, self.config.bucket, audio_key):
                    continue
                self.create_audio(place_id, hotspot_id, language, narration)

    def create_audio(
        self, place_id: str, hotspot_id: str, language: str, narration: dict[str, Any]
    ) -> None:
        labels = {
            "documented": "Documented",
            "oral_tradition": "According to oral tradition",
            "unverified": "Unverified",
        }
        parts = []
        for claim in narration.get("claims", []):
            if isinstance(claim, dict) and isinstance(claim.get("text"), str):
                label = labels.get(str(claim.get("label")), "Unverified")
                parts.append(f"{label}: {claim['text']}")
        if not parts:
            logger.warning("place=%s hotspot=%s step=audio_skip reason=no_claims", place_id, hotspot_id)
            return
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as output:
            temp_path = Path(output.name)
        try:
            logger.info("place=%s hotspot=%s step=audio language=%s", place_id, hotspot_id, language)
            gTTS(text=" ".join(parts), lang=language).save(str(temp_path))
            self.s3.upload_file(
                str(temp_path),
                self.config.bucket,
                f"places/{place_id}/content/audio/{hotspot_id}.{language}.mp3",
                ExtraArgs={"ContentType": "audio/mpeg"},
            )
            self.audit("audio.created", place_id, {"hotspot": hotspot_id, "language": language})
        finally:
            temp_path.unlink(missing_ok=True)

    def tier_storage(self) -> None:
        """Per-level tiering: keep demanded quality levels hot, move idle ones down."""
        now = datetime.now(timezone.utc)
        since = now - timedelta(days=self.config.tier_window_days)
        for place_id, meta in self.place_records():
            if meta.get("status") != "ready":
                continue
            manifest = self.get_json(f"places/{place_id}/pkg/manifest.json")
            if not isinstance(manifest, dict) or not manifest.get("rungs"):
                continue
            ready_at = parse_timestamp(meta.get("ready_at")) or now
            age_days = (now - ready_at).total_seconds() / 86400
            hits = ops.count_hits(self.s3, self.config.bucket, place_id, since)
            current = {
                item["Key"]: (item.get("StorageClass") or "STANDARD", item.get("Size", 0))
                for item in ops.iter_objects(self.s3, self.config.bucket, f"places/{place_id}/")
            }
            current_by_file = {
                rung["file"]: current.get(f"places/{place_id}/pkg/{rung['file']}", ("STANDARD", 0))[0]
                for rung in manifest["rungs"]
            }
            wanted = ops.decide_classes(
                manifest["rungs"],
                hits,
                age_days,
                self.config.tier_window_days,
                self.config.tier_min_hits,
                current_by_file,
            )
            plan = {f"places/{place_id}/pkg/{name}": cls for name, cls in wanted.items()}
            raw_key = f"places/{place_id}/raw/scan.ply"
            if raw_key in current:
                plan[raw_key] = ops.raw_class(
                    age_days, self.config.tier_raw_after_days, current[raw_key][1], current[raw_key][0]
                )

            levels = {}
            for rung in manifest["rungs"]:
                key = f"places/{place_id}/pkg/{rung['file']}"
                levels[rung["id"]] = {"hits": hits.get(rung["id"], 0), "class": plan.get(key, "STANDARD")}
            for key, target in plan.items():
                if key not in current or current[key][0] == target:
                    continue
                before = current[key][0]
                ops.change_class(self.s3, self.config.bucket, key, target)
                logger.info("place=%s step=tier key=%s from=%s to=%s", place_id, key, before, target)
                self.audit(
                    "storage.tiered",
                    place_id,
                    {
                        "object": key.split("/", 2)[2],
                        "from": before,
                        "to": target,
                        "hits": hits.get(Path(key).stem, 0),
                        "window_days": str(self.config.tier_window_days),
                    },
                )
            self.put_json(
                f"tiering/{place_id}.json",
                {
                    "place_id": place_id,
                    "at": utc_now(),
                    "window_days": self.config.tier_window_days,
                    "min_hits": self.config.tier_min_hits,
                    "levels": levels,
                    "raw_class": plan.get(raw_key),
                },
            )

    def run_once(self, force_tiering: bool = False) -> None:
        self.process_pending_uploads()
        self.make_audio()
        due = self.last_tiering is None or datetime.now(timezone.utc) - self.last_tiering >= timedelta(
            minutes=self.config.tier_every_minutes
        )
        if force_tiering or due:
            self.tier_storage()
            self.last_tiering = datetime.now(timezone.utc)

    def run_forever(self) -> None:
        while True:
            self.run_once()
            time.sleep(self.config.poll_seconds)


def object_exists(s3: Any, bucket: str, key: str) -> bool:
    try:
        s3.head_object(Bucket=bucket, Key=key)
        return True
    except s3.exceptions.ClientError as error:
        if error.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
            return False
        raise


def validate_ply_header(path: Path) -> None:
    with path.open("rb") as file:
        header = file.read(64 * 1024).decode("ascii", errors="replace")
    lines = header.splitlines()
    if not lines or lines[0].strip() != "ply":
        raise ValueError("PLY header must begin with 'ply'")
    if not any(line.startswith("element vertex ") for line in lines):
        raise ValueError("PLY header is missing an element vertex declaration")


def read_ply_info(path: Path) -> tuple[int, int, dict[str, Any]]:
    data = PlyData.read(str(path))
    vertex = data["vertex"]
    names = {str(name) for name in vertex.data.dtype.names or ()}
    if not {"x", "y", "z"} <= names:
        raise ValueError("PLY has no x, y, z positions, so it is not a splat scan")
    # A broken export can hold many copies of one point (all at the same place),
    # which converts into an empty scene; reject it with a clear message.
    extent = max(float(vertex.data[axis].max() - vertex.data[axis].min()) for axis in ("x", "y", "z"))
    if len(vertex.data) == 0 or not extent > 0:
        raise ValueError(
            f"PLY has no usable 3D data: all {len(vertex.data)} splats are at the same point. "
            "Re-export the scan from Scaniverse (Splat mode, after processing finishes) and upload again."
        )
    rest_count = sum(name.startswith("f_rest_") for name in names)
    if rest_count >= 45:
        sh_degree = 3
    elif rest_count >= 24:
        sh_degree = 2
    elif rest_count >= 9:
        sh_degree = 1
    else:
        sh_degree = 0
    return len(vertex.data), sh_degree, start_view(vertex.data)


def start_view(vertex: Any) -> dict[str, Any]:
    """Where the viewer should first look, in the splat's own coordinates.

    Scans include far-away background (Scaniverse adds a shell hundreds of
    metres out), so the bounding box is useless for framing. Look at the
    median point instead, far enough back to show the closest 60% of the
    splats (the scanned subject, usually before the room around it).
    """
    xyz = np.stack([vertex["x"], vertex["y"], vertex["z"]], axis=1).astype(np.float64)
    median = np.median(xyz, axis=0)
    radius = float(np.percentile(np.linalg.norm(xyz - median, axis=1), 60))
    return {
        "target": [round(float(value), 4) for value in median],
        "radius": round(max(radius, 0.05), 4),
    }


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def get_transform_version() -> str:
    result = subprocess.run(
        [splat_transform_command(), "--version"],
        check=True,
        capture_output=True,
        text=True,
    )
    return (result.stdout or result.stderr).strip()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_timestamp(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def main() -> None:
    parser = argparse.ArgumentParser(description="Process Atlas Lite uploads and narration audio.")
    parser.add_argument("--once", action="store_true", help="Process waiting work once and exit.")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    worker = Worker(load_config())
    if args.once:
        worker.run_once(force_tiering=True)
    else:
        worker.run_forever()


if __name__ == "__main__":
    main()
