/**
 * Append-only, hash-chained audit log in S3 (`audit/<seq>.json`).
 *
 * Every upload, approval, deletion, restore and storage-tier change adds a
 * record holding the hash of the record before it. Records are written with
 * a conditional "create only" write, so concurrent writers (web app and
 * worker) cannot fork the chain, and with Object Lock when the bucket has it,
 * so they cannot be deleted during the retention period.
 *
 * Logging never blocks the action it describes: a failed append is reported
 * on the server console, and the dashboard's chain check makes gaps visible.
 */

import { env } from "./env";
import {
  auditKey,
  GENESIS_HASH,
  recordHash,
  sha256Hex,
  verifyChain,
  type AuditRecord,
  type AuditValue,
  type ChainReport,
} from "./auditCore";
import { getJson, listAllKeys } from "./s3";
import { putJsonOnce } from "./storage";

const SEQ_RE = /^audit\/(\d{12})\.json$/;

/** SHA-256 of saved content (hotspots, sources, claims), so the log pins exactly what was saved. */
export function fingerprint(value: unknown): string {
  return sha256Hex(JSON.stringify(value));
}

async function lastSeq(): Promise<number> {
  const seqs = (await listAllKeys("audit/"))
    .map((key) => SEQ_RE.exec(key)?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number);
  return seqs.length ? Math.max(...seqs) : 0;
}

export async function appendAudit(entry: {
  actor: AuditRecord["actor"];
  action: string;
  place_id: string | null;
  details?: Record<string, AuditValue>;
}): Promise<void> {
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const seq = (await lastSeq()) + 1;
      const previous = seq > 1 ? await getJson<AuditRecord>(auditKey(seq - 1)) : null;
      const base = {
        seq,
        at: new Date().toISOString(),
        actor: entry.actor,
        action: entry.action,
        place_id: entry.place_id,
        details: entry.details ?? {},
        prev_hash: previous?.hash ?? GENESIS_HASH,
      };
      const record: AuditRecord = { ...base, hash: recordHash(base) };
      const { result } = await putJsonOnce(auditKey(seq), record, env.AUDIT_LOCK_DAYS);
      if (result === "written") return;
      // Someone else took this sequence number first; try the next one.
    }
    console.error("Audit append gave up after repeated conflicts", entry.action);
  } catch (error) {
    console.error("Audit append failed", entry.action, error);
  }
}

/** All records, oldest first. */
export async function readAuditLog(): Promise<AuditRecord[]> {
  const keys = (await listAllKeys("audit/")).filter((key) => SEQ_RE.test(key)).sort();
  const records = await Promise.all(keys.map((key) => getJson<AuditRecord>(key)));
  return records.filter((record): record is AuditRecord => record !== null);
}

export async function verifyAuditLog(): Promise<ChainReport & { records: AuditRecord[] }> {
  const records = await readAuditLog();
  return { ...verifyChain(records), records };
}
