/**
 * S3 client and helper functions for Atlas Lite.
 *
 * All S3 access goes through this module so the rest of the app
 * never touches AWS SDK directly.
 *
 * The S3 client is created lazily on first use so that `next build`
 * succeeds without .env.local present.
 */

import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "./env";

// ---------- Lazy S3 Client ----------

let _s3: S3Client | null = null;

function getClient(): S3Client {
  if (!_s3) {
    _s3 = new S3Client({
      region: env.AWS_REGION,
      followRegionRedirects: true,
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
    });
  }
  return _s3;
}

function getBucket(): string {
  return env.S3_BUCKET;
}

// ---------- Helpers ----------

/**
 * Read a JSON file from S3 and parse it.
 * Returns null if the key does not exist (NoSuchKey).
 */
export async function getJson<T = unknown>(key: string): Promise<T | null> {
  return (await getJsonWithEtag<T>(key))?.value ?? null;
}

export async function getJsonWithEtag<T>(key: string): Promise<{ value: T; etag?: string } | null> {
  try {
    const res = await getClient().send(
      new GetObjectCommand({ Bucket: getBucket(), Key: key })
    );
    const body = await res.Body?.transformToString("utf-8");
    if (!body) return null;
    return { value: JSON.parse(body) as T, etag: res.ETag };
  } catch (err: unknown) {
    if (isNoSuchKey(err)) return null;
    throw err;
  }
}

/**
 * Write a JSON object to S3.
 */
export async function putJson(key: string, obj: unknown, etag?: string): Promise<void> {
  await getClient().send(
    new PutObjectCommand({
      Bucket: getBucket(),
      Key: key,
      Body: JSON.stringify(obj, null, 2),
      IfMatch: etag,
      ContentType: "application/json",
    })
  );
}

/**
 * HEAD an object. Returns { contentLength } or null if missing.
 */
export async function headObject(
  key: string
): Promise<{ contentLength: number } | null> {
  try {
    const res = await getClient().send(
      new HeadObjectCommand({ Bucket: getBucket(), Key: key })
    );
    return { contentLength: res.ContentLength ?? 0 };
  } catch (err: unknown) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/**
 * List immediate "sub-folders" under a prefix using the `/` delimiter.
 * Returns the common-prefix strings (each ending with `/`).
 */
export async function listPrefixes(prefix: string): Promise<string[]> {
  const prefixes: string[] = [];
  let continuationToken: string | undefined;

  do {
    const res = await getClient().send(
      new ListObjectsV2Command({
        Bucket: getBucket(),
        Prefix: prefix,
        Delimiter: "/",
        ContinuationToken: continuationToken,
      })
    );

    if (res.CommonPrefixes) {
      for (const cp of res.CommonPrefixes) {
        if (cp.Prefix) prefixes.push(cp.Prefix);
      }
    }

    continuationToken = res.NextContinuationToken;
  } while (continuationToken);

  return prefixes;
}

/**
 * List ALL object keys under a prefix (no delimiter — recursive).
 */
export async function listAllKeys(prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let continuationToken: string | undefined;

  do {
    const res = await getClient().send(
      new ListObjectsV2Command({
        Bucket: getBucket(),
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    );

    if (res.Contents) {
      for (const obj of res.Contents) {
        if (obj.Key) keys.push(obj.Key);
      }
    }

    continuationToken = res.NextContinuationToken;
  } while (continuationToken);

  return keys;
}

/**
 * Delete every object under a prefix. Paginates the listing and
 * batch-deletes up to 1000 objects per request (S3 limit).
 * Returns the total number of deleted objects.
 */
export async function deletePrefix(prefix: string): Promise<number> {
  let totalDeleted = 0;

  // Keep listing and deleting until nothing remains
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const keys = await listAllKeys(prefix);
    if (keys.length === 0) break;

    // S3 batch delete supports up to 1000 keys per call
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000);
      await getClient().send(
        new DeleteObjectsCommand({
          Bucket: getBucket(),
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        })
      );
      totalDeleted += batch.length;
    }
  }

  return totalDeleted;
}

/**
 * List at most `maxKeys` objects under a prefix (used by the health check).
 */
export async function listObjects(
  prefix: string,
  maxKeys: number
): Promise<{ key: string; size: number }[]> {
  const res = await getClient().send(
    new ListObjectsV2Command({
      Bucket: getBucket(),
      Prefix: prefix,
      MaxKeys: maxKeys,
    })
  );
  return (res.Contents ?? []).map((obj) => ({
    key: obj.Key ?? "",
    size: obj.Size ?? 0,
  }));
}

/**
 * Delete a single object. Deleting a missing key is not an error in S3.
 */
export async function deleteObject(key: string): Promise<void> {
  await getClient().send(new DeleteObjectCommand({ Bucket: getBucket(), Key: key }));
}

/**
 * Presigned GET link for a private object (default 1 hour).
 */
export async function signedGetUrl(key: string, expiresInSeconds = 3600): Promise<string> {
  return getSignedUrl(getClient(), new GetObjectCommand({ Bucket: getBucket(), Key: key }), {
    expiresIn: expiresInSeconds,
  });
}

// Re-export the lazy client getter for modules that need the raw client
// (e.g. createPresignedPost in the places API)
export { getClient, getBucket };

// ---------- Error helpers ----------

function isNoSuchKey(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name: string }).name === "NoSuchKey"
  );
}

function isNotFound(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    ((err as { name: string }).name === "NotFound" ||
      (err as { name: string }).name === "NoSuchKey" ||
      ("$metadata" in err &&
        (err as { $metadata: { httpStatusCode?: number } }).$metadata
          .httpStatusCode === 404))
  );
}
