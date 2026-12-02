"""Storage management for the Atlas Lite worker.

- Audit log: append hash-chained records to ``audit/<seq>.json`` exactly like
  the web app (src/lib/auditCore.ts), so both writers share one chain.
- Per-level tiering: move each quality level (rung) of a place between S3
  storage classes based on how often viewers actually download it.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

logger = logging.getLogger("atlas-worker")

GENESIS_HASH = "0" * 64
AUDIT_KEY_RE = re.compile(r"^audit/(\d{12})\.json$")

HOT = "STANDARD"
WARM = "STANDARD_IA"
COLD = "GLACIER_IR"
# Standard-IA and Glacier Instant Retrieval bill every object as at least 128 KiB,
# so moving smaller objects out of Standard would cost more, not less.
MIN_COLD_BYTES = 128 * 1024


# ---------------------------------------------------------------- audit log

def canonical_json(value: Any) -> str:
    """Sorted keys, no spaces, raw UTF-8; identical to canonicalJson in auditCore.ts."""
    _check_whole_numbers(value)
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def _check_whole_numbers(value: Any) -> None:
    if isinstance(value, float):
        raise ValueError(f"Audit values must be whole numbers, got {value}")
    if isinstance(value, dict):
        for item in value.values():
            _check_whole_numbers(item)
    elif isinstance(value, list):
        for item in value:
            _check_whole_numbers(item)


def record_hash(record: dict[str, Any]) -> str:
    fields = {key: record[key] for key in ("seq", "at", "actor", "action", "place_id", "details", "prev_hash")}
    return hashlib.sha256(canonical_json(fields).encode("utf-8")).hexdigest()


def audit_key(seq: int) -> str:
    return f"audit/{seq:012d}.json"


def utc_iso() -> str:
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def append_audit(
    s3: Any,
    bucket: str,
    action: str,
    place_id: str | None,
    details: dict[str, Any],
    lock_days: int,
    actor: str = "worker",
) -> None:
    """Append one record; never raises (logging must not stop processing)."""
    try:
        for _ in range(6):
            seqs = [
                int(match.group(1))
                for key in iter_keys(s3, bucket, "audit/")
                if (match := AUDIT_KEY_RE.match(key))
            ]
            seq = max(seqs, default=0) + 1
            prev_hash = GENESIS_HASH
            if seq > 1:
                previous = json.loads(s3.get_object(Bucket=bucket, Key=audit_key(seq - 1))["Body"].read())
                prev_hash = previous["hash"]
            record = {
                "seq": seq,
                "at": utc_iso(),
                "actor": actor,
                "action": action,
                "place_id": place_id,
                "details": details,
                "prev_hash": prev_hash,
            }
            record["hash"] = record_hash(record)
            if _put_once(s3, bucket, audit_key(seq), record, lock_days):
                return
        logger.error("step=audit_failed action=%s reason=conflicts", action)
    except Exception as error:  # noqa: BLE001 - logging must never break the worker
        logger.error("step=audit_failed action=%s error=%s", action, error)


def _put_once(s3: Any, bucket: str, key: str, record: dict[str, Any], lock_days: int) -> bool:
    """Create the object only if the key is free; write-once (Object Lock) when possible."""
    body = json.dumps(record, indent=2, ensure_ascii=False).encode("utf-8")
    args = {"Bucket": bucket, "Key": key, "Body": body, "ContentType": "application/json", "IfNoneMatch": "*"}
    lock = {}
    if lock_days > 0:
        lock = {
            "ObjectLockMode": "GOVERNANCE",
            "ObjectLockRetainUntilDate": datetime.now(timezone.utc) + timedelta(days=lock_days),
        }
    try:
        s3.put_object(**args, **lock)
        return True
    except s3.exceptions.ClientError as error:
        status = error.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if status == 412:
            return False  # someone else took this sequence number
        if lock and status in (400, 403):
            # Bucket without Object Lock (400), or an IAM user not allowed to set
            # retention (403): write the record unlocked instead.
            try:
                s3.put_object(**args)
                return True
            except s3.exceptions.ClientError as retry:
                if retry.response.get("ResponseMetadata", {}).get("HTTPStatusCode") == 412:
                    return False
                raise
        raise


def iter_keys(s3: Any, bucket: str, prefix: str) -> Iterable[str]:
    for item in iter_objects(s3, bucket, prefix):
        yield item["Key"]


def iter_objects(s3: Any, bucket: str, prefix: str) -> Iterable[dict[str, Any]]:
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        yield from page.get("Contents", [])


# ---------------------------------------------------------------- tiering policy

def decide_classes(
    rungs: list[dict[str, Any]],
    hits: dict[str, int],
    place_age_days: float,
    window_days: float,
    min_hits: int,
    current: dict[str, str] | None = None,
) -> dict[str, str]:
    """Wanted storage class per rung file name.

    - The first rung is always hot: every visitor downloads it first.
    - Files under 128 KiB stay hot (colder classes would bill them as 128 KiB).
    - A rung downloaded at least ``min_hits`` times in the window is hot,
      promoting it back if it had been moved down.
    - Without enough evidence (the place has not been live for a full window)
      a rung keeps its current class: no data is no reason to move it.
    - Otherwise an unused rung moves to Standard-IA (cheaper to store, still
      instant to read).
    """
    current = current or {}
    wanted: dict[str, str] = {}
    for index, rung in enumerate(rungs):
        name = rung["file"]
        if index == 0 or rung.get("bytes", 0) < MIN_COLD_BYTES or hits.get(rung["id"], 0) >= min_hits:
            wanted[name] = HOT
        elif place_age_days < window_days:
            wanted[name] = current.get(name, HOT)
        else:
            wanted[name] = WARM
    return wanted


def raw_class(ready_age_days: float, raw_after_days: float, size: int, current: str = HOT) -> str:
    """The original upload is only read again for reprocessing: archive it once
    processed, and keep it archived (reprocessing can read Glacier IR directly)."""
    if current == COLD:
        return COLD
    if size >= MIN_COLD_BYTES and ready_age_days >= raw_after_days:
        return COLD
    return current


def count_hits(s3: Any, bucket: str, place_id: str, since: datetime) -> dict[str, int]:
    """Downloads per rung id from access events newer than ``since``."""
    hits: dict[str, int] = {}
    for item in iter_objects(s3, bucket, f"access/{place_id}/"):
        if item["LastModified"] < since:
            continue
        try:
            event = json.loads(s3.get_object(Bucket=bucket, Key=item["Key"])["Body"].read())
        except Exception:  # noqa: BLE001 - a bad event must not stop tiering
            continue
        for rung_id in event.get("rungs", []):
            if isinstance(rung_id, str):
                hits[rung_id] = hits.get(rung_id, 0) + 1
    return hits


def change_class(s3: Any, bucket: str, key: str, storage_class: str) -> None:
    """Rewrite an object in place with a new storage class (same content and metadata)."""
    s3.copy_object(
        Bucket=bucket,
        Key=key,
        CopySource={"Bucket": bucket, "Key": key},
        StorageClass=storage_class,
        MetadataDirective="COPY",
    )


STORY_JSON_RE = re.compile(r"^places/([^/]+)/content/stories/([0-9a-f-]{36})\.json$")


# gTTS Indian English (female) voice: lang "en" served from google.co.in.
NARRATION_VOICE = "en-IN"
NARRATION_GTTS = {"lang": "en", "tld": "co.in"}


def story_narration_fingerprint(title: str, text: str) -> str:
    """Same value as narrationFingerprint in src/lib/storyAudio.ts (includes the voice)."""
    return hashlib.sha256((title + "\n" + text + "\n" + NARRATION_VOICE).encode("utf-8")).hexdigest()[:16]


def story_narration_key(place_id: str, story_id: str, title: str, text: str) -> str:
    fingerprint = story_narration_fingerprint(title, text)
    return f"places/{place_id}/content/stories/{story_id}.narration.{fingerprint}.mp3"
