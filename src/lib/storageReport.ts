/**
 * Builds the storage dashboard report straight from S3: what is stored where
 * (per place, per quality level, per storage class), how it is protected
 * (versions, replication, encryption, Object Lock), what the tiering policy
 * decided and why, and whether the audit chain is intact.
 */

import { verifyAuditLog } from "./audit";
import type { AuditRecord } from "./auditCore";
import type { Manifest } from "./content";
import { listPlaces, type PlaceMeta } from "./places";
import { getJson } from "./s3";
import { bucketProtection, headDetails, listObjectsDetailed, listVersions, type BucketProtection } from "./storage";

/**
 * Approximate S3 list prices, USD per GB-month, for ap-southeast-2 (Sydney).
 * Standard-IA from AWS's 2023 price-cut post; Standard and Glacier Instant
 * Retrieval are estimates. Check https://aws.amazon.com/s3/pricing/ and edit
 * here for a precise report.
 */
export const PRICE_PER_GB_MONTH: Record<string, number> = {
  STANDARD: 0.025,
  STANDARD_IA: 0.0138,
  GLACIER_IR: 0.005,
};
/** Standard-IA and Glacier IR bill each object as at least 128 KiB. */
const MIN_BILLABLE_BYTES: Record<string, number> = { STANDARD_IA: 128 * 1024, GLACIER_IR: 128 * 1024 };

export function monthlyCost(bytes: number, storageClass: string): number {
  const billable = Math.max(bytes, MIN_BILLABLE_BYTES[storageClass] ?? 0);
  return (billable / 1024 ** 3) * (PRICE_PER_GB_MONTH[storageClass] ?? PRICE_PER_GB_MONTH.STANDARD);
}

export type LevelRow = {
  id: string;
  bytes: number;
  splats: number;
  storageClass: string;
  hits: number | null;
  replication: string | null;
};

export type PlaceStorage = {
  id: string;
  name: string;
  status: string;
  raw: { bytes: number; storageClass: string; replication: string | null } | null;
  levels: LevelRow[];
  otherBytes: number;
  totalBytes: number;
  compressionRatio: number | null;
  monthlyCost: number;
  monthlyCostAllStandard: number;
  tieredAt: string | null;
};

export type StorageReport = {
  generatedAt: string;
  bucket: BucketProtection;
  prices: Record<string, number>;
  places: PlaceStorage[];
  totals: { currentBytes: number; versionBytes: number; versionCount: number; monthlyCost: number; monthlyCostAllStandard: number };
  audit: {
    ok: boolean;
    count: number;
    brokenAt: number | null;
    reason: string | null;
    latestLocked: string | null;
    recent: AuditRecord[];
  };
};

type TieringSummary = { at: string; levels: Record<string, { hits: number; class: string }> };

async function placeStorage({ id, name, status, manifest_file }: PlaceMeta): Promise<PlaceStorage> {
  const [objects, manifest, tiering] = await Promise.all([
    listObjectsDetailed(`places/${id}/`),
    getJson<Manifest>(`places/${id}/pkg/${manifest_file ?? "manifest.json"}`),
    getJson<TieringSummary>(`tiering/${id}.json`),
  ]);
  const byKey = new Map(objects.map((object) => [object.key, object]));
  const rawPrefix = `places/${id}/raw/`;
  const rawObjects = objects.filter((object) => object.key.startsWith(rawPrefix));
  const rawBytes = rawObjects.reduce((sum, object) => sum + object.size, 0);
  const rawClasses = new Set(rawObjects.map((object) => object.storageClass));
  const rungs = manifest?.rungs ?? [];
  const largestRung = rungs.at(-1);
  // Replication status needs a HEAD request; check the two biggest objects.
  const [rawHead, topHead] = await Promise.all([
    rawObjects.length === 1 ? headDetails(rawObjects[0].key) : null,
    largestRung ? headDetails(`places/${id}/pkg/${largestRung.file}`) : null,
  ]);

  const levels: LevelRow[] = rungs.map((rung) => {
    const object = byKey.get(`places/${id}/pkg/${rung.file}`);
    return {
      id: rung.id,
      bytes: object?.size ?? rung.bytes,
      splats: rung.splats,
      storageClass: object?.storageClass ?? "missing",
      hits: tiering?.levels[rung.id]?.hits ?? null,
      replication: rung.id === largestRung?.id ? (topHead?.replication ?? null) : null,
    };
  });
  const levelKeys = new Set(rungs.map((rung) => `places/${id}/pkg/${rung.file}`));
  const otherBytes = objects
    .filter((object) => !object.key.startsWith(rawPrefix) && !levelKeys.has(object.key))
    .reduce((sum, object) => sum + object.size, 0);
  const totalBytes = objects.reduce((sum, object) => sum + object.size, 0);
  const cost = objects.reduce((sum, object) => sum + monthlyCost(object.size, object.storageClass), 0);
  const costStandard = objects.reduce((sum, object) => sum + monthlyCost(object.size, "STANDARD"), 0);
  const topBytes = levels.at(-1)?.bytes ?? 0;

  return {
    id,
    name,
    status,
    raw: rawObjects.length
      ? { bytes: rawBytes, storageClass: rawClasses.size > 1 ? "Mixed" : rawObjects[0].storageClass, replication: rawHead?.replication ?? null }
      : null,
    levels,
    otherBytes,
    totalBytes,
    compressionRatio: rawBytes && topBytes ? rawBytes / topBytes : null,
    monthlyCost: cost,
    monthlyCostAllStandard: costStandard,
    tieredAt: tiering?.at ?? null,
  };
}

export async function buildStorageReport(): Promise<StorageReport> {
  const [bucket, places, chain] = await Promise.all([bucketProtection(), listPlaces({ includeUnlisted: true }), verifyAuditLog()]);
  const rows = await Promise.all(places.map(placeStorage));

  // Older versions kept by versioning are the "backup" footprint.
  let versionBytes = 0;
  let versionCount = 0;
  if (bucket.versioning === "Enabled" || bucket.versioning === "Suspended") {
    for (const entry of await listVersions("places/")) {
      if (!entry.isLatest && !entry.isDeleteMarker) {
        versionBytes += entry.size;
        versionCount += 1;
      }
    }
  }

  const latest = chain.records.at(-1);
  const latestHead = latest ? await headDetails(`audit/${String(latest.seq).padStart(12, "0")}.json`) : null;

  return {
    generatedAt: new Date().toISOString(),
    bucket,
    prices: PRICE_PER_GB_MONTH,
    places: rows.sort((a, b) => b.totalBytes - a.totalBytes),
    totals: {
      currentBytes: rows.reduce((sum, row) => sum + row.totalBytes, 0),
      versionBytes,
      versionCount,
      monthlyCost: rows.reduce((sum, row) => sum + row.monthlyCost, 0),
      monthlyCostAllStandard: rows.reduce((sum, row) => sum + row.monthlyCostAllStandard, 0),
    },
    audit: {
      ok: chain.ok,
      count: chain.count,
      brokenAt: chain.brokenAt,
      reason: chain.reason,
      latestLocked: latestHead?.lockMode && latestHead.lockUntil ? `${latestHead.lockMode} until ${latestHead.lockUntil}` : null,
      recent: chain.records.slice(-25).reverse(),
    },
  };
}
