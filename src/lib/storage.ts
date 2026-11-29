/**
 * Storage-management operations on top of s3.ts: object details (size,
 * storage class, replication), versions and delete markers (backup and
 * restore), conditional and write-once (Object Lock) writes, and the
 * bucket's protection settings for the storage dashboard.
 */

import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  GetBucketEncryptionCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketReplicationCommand,
  GetBucketVersioningCommand,
  GetObjectLockConfigurationCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getBucket, getClient } from "./s3";

export type ObjectInfo = { key: string; size: number; storageClass: string; lastModified: string };

/** Every current object under a prefix, with size and storage class. */
export async function listObjectsDetailed(prefix: string): Promise<ObjectInfo[]> {
  const objects: ObjectInfo[] = [];
  let token: string | undefined;
  do {
    const page = await getClient().send(
      new ListObjectsV2Command({ Bucket: getBucket(), Prefix: prefix, ContinuationToken: token })
    );
    for (const item of page.Contents ?? []) {
      if (!item.Key) continue;
      objects.push({
        key: item.Key,
        size: item.Size ?? 0,
        storageClass: item.StorageClass ?? "STANDARD",
        lastModified: item.LastModified?.toISOString() ?? "",
      });
    }
    token = page.NextContinuationToken;
  } while (token);
  return objects;
}

export type VersionEntry = {
  key: string;
  versionId: string;
  isLatest: boolean;
  isDeleteMarker: boolean;
  size: number;
  lastModified: string;
};

/** All versions and delete markers under a prefix (needs bucket versioning). */
export async function listVersions(prefix: string): Promise<VersionEntry[]> {
  const entries: VersionEntry[] = [];
  let keyMarker: string | undefined;
  let versionMarker: string | undefined;
  do {
    const page = await getClient().send(
      new ListObjectVersionsCommand({
        Bucket: getBucket(),
        Prefix: prefix,
        KeyMarker: keyMarker,
        VersionIdMarker: versionMarker,
      })
    );
    for (const version of page.Versions ?? []) {
      if (!version.Key || !version.VersionId) continue;
      entries.push({
        key: version.Key,
        versionId: version.VersionId,
        isLatest: Boolean(version.IsLatest),
        isDeleteMarker: false,
        size: version.Size ?? 0,
        lastModified: version.LastModified?.toISOString() ?? "",
      });
    }
    for (const marker of page.DeleteMarkers ?? []) {
      if (!marker.Key || !marker.VersionId) continue;
      entries.push({
        key: marker.Key,
        versionId: marker.VersionId,
        isLatest: Boolean(marker.IsLatest),
        isDeleteMarker: true,
        size: 0,
        lastModified: marker.LastModified?.toISOString() ?? "",
      });
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
  } while (keyMarker);
  return entries;
}

/** Read one specific (possibly deleted) version of a JSON object. */
export async function getJsonVersion<T>(key: string, versionId: string): Promise<T | null> {
  try {
    const response = await getClient().send(new GetObjectCommand({ Bucket: getBucket(), Key: key, VersionId: versionId }));
    const body = await response.Body?.transformToString("utf-8");
    return body ? (JSON.parse(body) as T) : null;
  } catch {
    return null;
  }
}

/** Remove many specific versions and delete markers, 1000 per request. */
export async function deleteVersions(entries: { key: string; versionId: string }[]): Promise<number> {
  for (let i = 0; i < entries.length; i += 1000) {
    const batch = entries.slice(i, i + 1000);
    await getClient().send(
      new DeleteObjectsCommand({
        Bucket: getBucket(),
        Delete: { Objects: batch.map((entry) => ({ Key: entry.key, VersionId: entry.versionId })), Quiet: true },
      })
    );
  }
  return entries.length;
}

/** Remove one specific version or delete marker. */
export async function deleteVersion(key: string, versionId: string): Promise<void> {
  await getClient().send(new DeleteObjectCommand({ Bucket: getBucket(), Key: key, VersionId: versionId }));
}

export type HeadDetails = {
  size: number;
  storageClass: string;
  replication: string | null;
  encryption: string | null;
  lockMode: string | null;
  lockUntil: string | null;
};

export async function headDetails(key: string): Promise<HeadDetails | null> {
  try {
    const head = await getClient().send(new HeadObjectCommand({ Bucket: getBucket(), Key: key }));
    return {
      size: head.ContentLength ?? 0,
      storageClass: head.StorageClass ?? "STANDARD",
      replication: head.ReplicationStatus ?? null,
      encryption: head.ServerSideEncryption ?? null,
      lockMode: head.ObjectLockMode ?? null,
      lockUntil: head.ObjectLockRetainUntilDate?.toISOString() ?? null,
    };
  } catch (error) {
    if (errorName(error) === "NotFound" || httpStatus(error) === 404) return null;
    throw error;
  }
}

export type WriteOnceResult = "written" | "exists";

/**
 * Create an object only if the key is free (S3 conditional write), so two
 * writers can never both claim the same audit sequence number. With
 * `lockDays`, the object is also write-once for that long (Object Lock,
 * governance mode); if the bucket does not have Object Lock, it is written
 * without the lock and `locked` is false.
 */
export async function putJsonOnce(
  key: string,
  value: unknown,
  lockDays = 0
): Promise<{ result: WriteOnceResult; locked: boolean }> {
  const body = JSON.stringify(value, null, 2);
  const send = (lock: boolean) =>
    getClient().send(
      new PutObjectCommand({
        Bucket: getBucket(),
        Key: key,
        Body: body,
        ContentType: "application/json",
        IfNoneMatch: "*",
        ...(lock
          ? {
              ObjectLockMode: "GOVERNANCE" as const,
              ObjectLockRetainUntilDate: new Date(Date.now() + lockDays * 86_400_000),
            }
          : {}),
      })
    );
  try {
    await send(lockDays > 0);
    return { result: "written", locked: lockDays > 0 };
  } catch (error) {
    if (httpStatus(error) === 412 || errorName(error) === "PreconditionFailed") return { result: "exists", locked: false };
    // Bucket without Object Lock (400), or an IAM user not allowed to set
    // retention (403): write the record unlocked instead.
    if (lockDays > 0 && (httpStatus(error) === 400 || httpStatus(error) === 403)) {
      try {
        await send(false);
        return { result: "written", locked: false };
      } catch (retry) {
        if (httpStatus(retry) === 412 || errorName(retry) === "PreconditionFailed") return { result: "exists", locked: false };
        throw retry;
      }
    }
    throw error;
  }
}

export type BucketProtection = {
  versioning: string;
  objectLock: string;
  encryption: string;
  replication: string;
  lifecycleRules: string[];
};

/** The bucket's protection settings; "unknown" when the IAM user may not read one. */
export async function bucketProtection(): Promise<BucketProtection> {
  const bucket = getBucket();
  const client = getClient();
  const read = async <T>(fn: () => Promise<T>, missing: T, unknown: T): Promise<T> => {
    try {
      return await fn();
    } catch (error) {
      const name = errorName(error);
      if (name === "AccessDenied" || httpStatus(error) === 403) return unknown;
      if (/NotFound|NoSuch|ConfigurationNotFound/.test(name) || httpStatus(error) === 404) return missing;
      return unknown;
    }
  };
  const [versioning, objectLock, encryption, replication, lifecycleRules] = await Promise.all([
    read(async () => (await client.send(new GetBucketVersioningCommand({ Bucket: bucket }))).Status ?? "Off", "Off", "unknown"),
    read(
      async () =>
        (await client.send(new GetObjectLockConfigurationCommand({ Bucket: bucket }))).ObjectLockConfiguration
          ?.ObjectLockEnabled === "Enabled"
          ? "Enabled"
          : "Off",
      "Off",
      "unknown"
    ),
    read(
      async () => {
        const rules = (await client.send(new GetBucketEncryptionCommand({ Bucket: bucket })))
          .ServerSideEncryptionConfiguration?.Rules;
        return rules?.[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm ?? "Off";
      },
      "Off",
      "unknown"
    ),
    read(
      async () => {
        const rules = (await client.send(new GetBucketReplicationCommand({ Bucket: bucket }))).ReplicationConfiguration?.Rules ?? [];
        const enabled = rules.filter((rule) => rule.Status === "Enabled");
        return enabled.length
          ? enabled.map((rule) => (rule.Destination?.Bucket ?? "").replace("arn:aws:s3:::", "")).join(", ")
          : "Off";
      },
      "Off",
      "unknown"
    ),
    read(
      async () =>
        ((await client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }))).Rules ?? [])
          .filter((rule) => rule.Status === "Enabled")
          .map((rule) => rule.ID ?? "unnamed rule"),
      [] as string[],
      ["unknown"]
    ),
  ]);
  return { versioning, objectLock, encryption, replication, lifecycleRules };
}

function errorName(error: unknown): string {
  return typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
}

function httpStatus(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "$metadata" in error
    ? (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    : undefined;
}
