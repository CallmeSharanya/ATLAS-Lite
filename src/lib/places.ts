import type { Refinement } from "./refinements";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { env, EnvConfigurationError } from "./env";
import {
  getClient,
  getBucket,
  getJson,
  headObject,
  listPrefixes,
  putJson,
  deletePrefix,
} from "./s3";
import { isWithinRadius } from "./geo";

export { haversineDistanceM, isWithinRadius } from "./geo";

export type PlaceStatus =
  | "awaiting_upload"
  | "awaiting_images"
  | "uploaded"
  | "panorama_queued"
  | "panorama_processing"
  | "processing"
  | "ready"
  | "failed";

export type PlaceMeta = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  accuracy_m?: number;
  status: PlaceStatus;
  created_at: string;
  uploaded_at?: string;
  ready_at?: string;
  manifest_file?: string;
  raw_bytes?: number;
  orientation_euler_deg?: [number, number, number];
  error?: string | null;
  capture_mode?: "inside";
  source_type?: "ply" | "images" | "video";
  image_count?: number;
  object_reconstruction?: boolean;
  listed_at?: string | null;
  failure_hint?: string;
  refinements?: Refinement[];
  pending_refinement?: Refinement | { id: string; count: 0; side?: never; restore_object_mode?: boolean } | null;
  refinement_error?: string | null;
  /** SHA-256 (hex) the uploader's browser computed before uploading. */
  upload_sha256?: string;
  /** How the upload's integrity was checked: by S3 on arrival, or not at all (old uploads). */
  upload_integrity?: "s3-verified" | "unverified";
};

export type PublicPlace = Pick<
  PlaceMeta,
  "id" | "name" | "lat" | "lng" | "status"
>;

type CachedPlaces = { expiresAt: number; places: PlaceMeta[] };
let cache: CachedPlaces | null = null;

export function invalidatePlacesCache(): void {
  cache = null;
}

export async function listPlaces({ includeUnlisted = false } = {}): Promise<PlaceMeta[]> {
  if (cache && cache.expiresAt > Date.now()) {
    return includeUnlisted ? cache.places : cache.places.filter((place) => !place.object_reconstruction && place.listed_at !== null);
  }

  const prefixes = await listPrefixes("places/");
  const places = (
    await Promise.all(
      prefixes.map((prefix) => getJson<PlaceMeta>(`${prefix}meta.json`))
    )
  ).filter((place): place is PlaceMeta => place !== null);

  cache = { places, expiresAt: Date.now() + 30_000 };
  return includeUnlisted ? places : places.filter((place) => !place.object_reconstruction && place.listed_at !== null);
}

export async function getPlace(id: string): Promise<PlaceMeta | null> {
  return getJson<PlaceMeta>(`places/${id}/meta.json`);
}

export async function savePlace(place: PlaceMeta): Promise<void> {
  await putJson(`places/${place.id}/meta.json`, place);
  invalidatePlacesCache();
}

export function publicPlace(place: PlaceMeta): PublicPlace {
  return {
    id: place.id,
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    status: place.status === "panorama_queued" ? "uploaded" : place.status === "panorama_processing" ? "processing" : place.status,
  };
}

export function generatePlaceId(): string {
  return randomBytes(4).toString("hex");
}

export function constantTimeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function requireUploadCode(value: string | null): void {
  if (!value || !constantTimeEqual(value, env.UPLOAD_CODE)) {
    throw new PlaceAuthError();
  }
}

export function requireAdminToken(value: string | null): void {
  if (!value || !constantTimeEqual(value, env.ADMIN_TOKEN)) {
    throw new PlaceAuthError("Invalid or missing admin token");
  }
}

export class PlaceAuthError extends Error {
  constructor(message = "Invalid or missing upload code") {
    super(message);
    this.name = "PlaceAuthError";
  }
}

/** True for a 64-character lowercase hex SHA-256. */
export function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/**
 * Presigned POST for the raw scan. With the browser's SHA-256, S3 itself
 * checks the received bytes against it and rejects a corrupted upload.
 */
export async function createUpload(
  id: string,
  sha256Hex?: string
): Promise<{ url: string; fields: Record<string, string> }> {
  return createPresignedPost(getClient(), {
    Bucket: getBucket(),
    Key: `places/${id}/raw/scan.ply`,
    Conditions: [["content-length-range", 1, env.MAX_UPLOAD_MB * 1_000_000]],
    Fields: {
      "Content-Type": "application/octet-stream",
      ...(sha256Hex
        ? {
            "x-amz-checksum-algorithm": "SHA256",
            "x-amz-checksum-sha256": Buffer.from(sha256Hex, "hex").toString("base64"),
          }
        : {}),
    },
    Expires: 900,
  });
}

export function videoUploadKey(id: string): string {
  return `places/${id}/raw/video`;
}

export function createVideoUpload(id: string) {
  return createPresignedPost(getClient(), {
    Bucket: getBucket(),
    Key: videoUploadKey(id),
    Conditions: [["content-length-range", 1, env.MAX_UPLOAD_MB * 1_000_000]],
    Fields: { "Content-Type": "application/octet-stream" },
    Expires: 900,
  });
}

export async function createImageUploads(
  id: string,
  count: number
): Promise<Array<{ key: string; url: string; fields: Record<string, string> }>> {
  return Promise.all(
    Array.from({ length: count }, async (_, index) => {
      const key = `places/${id}/raw/images/${String(index).padStart(3, "0")}.jpg`;
      const upload = await createPresignedPost(getClient(), {
        Bucket: getBucket(),
        Key: key,
        Conditions: [["content-length-range", 1, env.MAX_UPLOAD_MB * 1_000_000]],
        Fields: { "Content-Type": "application/octet-stream" },
        Expires: 900,
      });
      return { key, ...upload };
    })
  );
}

export async function findDuplicate(
  lat: number,
  lng: number
): Promise<PlaceMeta | null> {
  const places = await listPlaces();
  return (
    places.find(
      (place) =>
        ["uploaded", "processing", "ready"].includes(place.status) &&
        isWithinRadius(place, lat, lng, env.DUPLICATE_RADIUS_M)
    ) ?? null
  );
}

export async function completePlaceUpload(id: string): Promise<PlaceMeta> {
  const place = await getPlace(id);
  if (!place) throw new PlaceNotFoundError();
  if (place.status !== "awaiting_upload") {
    throw new PlaceStateError("This place is no longer awaiting an upload");
  }

  const object = await headObject(`places/${id}/raw/scan.ply`);
  if (!object) throw new PlaceInputError("No uploaded PLY file was found");
  if (object.contentLength > env.MAX_UPLOAD_MB * 1_000_000) {
    await deletePrefix(`places/${id}/raw/`);
    throw new PlaceInputError(
      `The upload exceeds the ${env.MAX_UPLOAD_MB} MB limit`
    );
  }

  // S3 stored the SHA-256 it verified on arrival; compare it with the browser's.
  let integrity: PlaceMeta["upload_integrity"] = "unverified";
  if (place.upload_sha256) {
    const head = await getClient().send(
      new HeadObjectCommand({ Bucket: getBucket(), Key: `places/${id}/raw/scan.ply`, ChecksumMode: "ENABLED" })
    );
    const stored = head.ChecksumSHA256 ? Buffer.from(head.ChecksumSHA256, "base64").toString("hex") : "";
    if (stored !== place.upload_sha256) {
      await deletePrefix(`places/${id}/raw/`);
      throw new PlaceInputError("The uploaded file does not match its checksum. Please upload it again.");
    }
    integrity = "s3-verified";
  }

  const updated: PlaceMeta = {
    ...place,
    status: "uploaded",
    uploaded_at: new Date().toISOString(),
    raw_bytes: object.contentLength,
    upload_integrity: integrity,
  };
  await savePlace(updated);
  return updated;
}

export class PlaceNotFoundError extends Error {
  constructor() {
    super("Place not found");
    this.name = "PlaceNotFoundError";
  }
}

export class PlaceInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceInputError";
  }
}

export class PlaceStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceStateError";
  }
}

export function isStorageConfigurationError(error: unknown): boolean {
  if (error instanceof EnvConfigurationError) return true;
  if (typeof error !== "object" || error === null) return false;
  const name = "name" in error ? String(error.name) : "";
  const status =
    "$metadata" in error &&
    typeof error.$metadata === "object" &&
    error.$metadata !== null &&
    "httpStatusCode" in error.$metadata
      ? error.$metadata.httpStatusCode
      : undefined;
  return (
    name === "InvalidAccessKeyId" ||
    name === "SignatureDoesNotMatch" ||
    name === "AccessDenied" ||
    status === 401 ||
    status === 403
  );
}
