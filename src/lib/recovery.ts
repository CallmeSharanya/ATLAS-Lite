/**
 * Backup and restore for places, built on S3 versioning.
 *
 * With versioning on, a normal delete only adds "delete markers": the place
 * disappears from the app but every earlier version stays recoverable.
 * Restore removes those markers so the last versions become current again.
 * Permanent delete removes every version and marker (for privacy requests).
 * Without versioning, a normal delete is already permanent.
 */

import { invalidatePlacesCache, type PlaceMeta } from "./places";
import { deleteVersions, getJsonVersion, listVersions, type VersionEntry } from "./storage";

export type DeletedPlace = { id: string; name: string; deleted_at: string; versions: number };

const META_RE = /^places\/([0-9a-f]{8}|[0-9a-f]{32})\/meta\.json$/;

/** Places whose meta.json currently ends in a delete marker but has older versions. */
export async function listDeletedPlaces(): Promise<DeletedPlace[]> {
  const entries = await listVersions("places/");
  const byKey = new Map<string, VersionEntry[]>();
  for (const entry of entries) byKey.set(entry.key, [...(byKey.get(entry.key) ?? []), entry]);

  const deleted: DeletedPlace[] = [];
  for (const [key, versions] of byKey) {
    const id = META_RE.exec(key)?.[1];
    if (!id) continue;
    const latest = versions.find((version) => version.isLatest);
    const lastData = versions
      .filter((version) => !version.isDeleteMarker)
      .sort((a, b) => b.lastModified.localeCompare(a.lastModified))[0];
    if (!latest?.isDeleteMarker || !lastData) continue;
    const meta = await getJsonVersion<PlaceMeta>(key, lastData.versionId);
    deleted.push({
      id,
      name: meta?.name ?? id,
      deleted_at: latest.lastModified,
      versions: entries.filter((entry) => entry.key.startsWith(`places/${id}/`) && !entry.isDeleteMarker).length,
    });
  }
  return deleted.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}

/** Remove the delete markers on top of a place's objects. Returns objects restored. */
export async function restorePlace(id: string): Promise<number> {
  const entries = await listVersions(`places/${id}/`);
  const markers = entries.filter((entry) => entry.isDeleteMarker && entry.isLatest);
  await deleteVersions(markers);
  invalidatePlacesCache();
  return markers.length;
}

/** Remove every version and delete marker of a place. Returns how many remain (should be 0). */
export async function purgePlace(id: string): Promise<{ removed: number; remaining: number }> {
  const prefix = `places/${id}/`;
  const removed = await deleteVersions(await listVersions(prefix));
  invalidatePlacesCache();
  return { removed, remaining: (await listVersions(prefix)).length };
}
