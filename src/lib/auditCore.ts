/**
 * Hash-chained audit log: record format, hashing and chain verification.
 *
 * Each record stores the hash of the record before it, so changing or
 * removing any old record breaks every hash after it. The worker (Python)
 * writes records too, so the hash input must be byte-identical in both
 * languages: canonical JSON with sorted keys, no spaces, raw UTF-8, and only
 * strings, integers, booleans, null, arrays and objects (no fractions).
 */

import { createHash } from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

export type AuditValue = string | number | boolean | null | AuditValue[] | { [key: string]: AuditValue };

export type AuditRecord = {
  seq: number;
  at: string;
  actor: "uploader" | "admin" | "worker" | "system";
  action: string;
  place_id: string | null;
  details: Record<string, AuditValue>;
  prev_hash: string;
  hash: string;
};

/** JSON with sorted keys and no whitespace; integers only, so Python matches. */
export function canonicalJson(value: AuditValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error(`Audit values must be whole numbers, got ${value}`);
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Hash of a record: everything except the hash field itself. */
export function recordHash(record: Omit<AuditRecord, "hash">): string {
  const { seq, at, actor, action, place_id, details, prev_hash } = record;
  return sha256Hex(canonicalJson({ seq, at, actor, action, place_id, details, prev_hash }));
}

/** S3 key for a sequence number; zero-padded so keys sort in order. */
export function auditKey(seq: number): string {
  return `audit/${String(seq).padStart(12, "0")}.json`;
}

export type ChainReport = {
  ok: boolean;
  count: number;
  /** Sequence number of the first bad record, when not ok. */
  brokenAt: number | null;
  reason: string | null;
  lastHash: string;
};

/** Check sequence numbers, each record's own hash, and the links between them. */
export function verifyChain(records: AuditRecord[]): ChainReport {
  const sorted = [...records].sort((a, b) => a.seq - b.seq);
  let prev = GENESIS_HASH;
  for (let index = 0; index < sorted.length; index += 1) {
    const record = sorted[index];
    const fail = (reason: string): ChainReport => ({ ok: false, count: sorted.length, brokenAt: record.seq, reason, lastHash: prev });
    if (record.seq !== index + 1) return fail(`record ${index + 1} is missing`);
    if (record.prev_hash !== prev) return fail("does not link to the record before it");
    let expected: string;
    try {
      expected = recordHash(record);
    } catch {
      return fail("contains a value that cannot be hashed");
    }
    if (record.hash !== expected) return fail("its contents were changed after it was written");
    prev = record.hash;
  }
  return { ok: true, count: sorted.length, brokenAt: null, reason: null, lastHash: prev };
}
