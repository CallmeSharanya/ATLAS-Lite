/**
 * Reads the generated package (manifest + SOG rungs) and the authored content
 * (hotspots, sources, narration) of a place from S3.
 */

import { getJson, headObject, listAllKeys, signedGetUrl } from "./s3";
import { getPlace, PlaceNotFoundError, PlaceStateError, type PlaceMeta } from "./places";
import type { Hotspot, Narration, Source } from "./narration";

export type Rung = {
  id: string;
  file: string;
  bytes: number;
  splats: number;
  sh_degree: number;
  min_device_memory_gb: number;
  /** Presigned GET link, valid for one hour. */
  url?: string;
};

export type Manifest = {
  schema: number;
  place_id: string;
  source?: Record<string, unknown>;
  tooling?: Record<string, unknown>;
  rungs: Rung[];
  built_at?: string;
  /** Start view from the worker: dense core of the scan, in splat coordinates. */
  view?: { target: [number, number, number]; radius: number };
};

export type NarrationWithAudio = Narration & { audio_url?: string };

export type PlacePackage = {
  meta: Pick<PlaceMeta, "id" | "name" | "status" | "orientation_euler_deg">;
  manifest: Manifest;
  hotspots: Hotspot[];
  sources: Source[];
  narrations: NarrationWithAudio[];
};

const NARRATION_KEY_RE = /\/content\/narration\/([^/.]+)\.([^/.]+)\.json$/;

export function contentKey(id: string, name: "hotspots" | "sources"): string {
  return `places/${id}/content/${name}.json`;
}

export function narrationKey(id: string, hotspotId: string, language: string): string {
  return `places/${id}/content/narration/${hotspotId}.${language}.json`;
}

export function audioKey(id: string, hotspotId: string, language: string): string {
  return `places/${id}/content/audio/${hotspotId}.${language}.mp3`;
}

async function readNarrations(id: string, approvedOnly: boolean): Promise<NarrationWithAudio[]> {
  const keys = (await listAllKeys(`places/${id}/content/narration/`)).filter((key) =>
    NARRATION_KEY_RE.test(key)
  );
  const narrations = await Promise.all(
    keys.map(async (key): Promise<NarrationWithAudio | null> => {
      const narration = await getJson<Narration>(key);
      if (!narration || (approvedOnly && narration.status !== "approved")) return null;
      const [, hotspotId, language] = key.match(NARRATION_KEY_RE) as RegExpMatchArray;
      const audio = audioKey(id, hotspotId, language);
      const hasAudio = narration.status === "approved" && (await headObject(audio)) !== null;
      return {
        ...narration,
        hotspot_id: hotspotId,
        language,
        ...(hasAudio ? { audio_url: await signedGetUrl(audio) } : {}),
      };
    })
  );
  return narrations.filter((narration): narration is NarrationWithAudio => narration !== null);
}

/**
 * Everything the viewer needs for one place. Public callers get approved
 * narration only; the admin editor passes approvedOnly = false to see drafts.
 */
export async function getPlacePackage(id: string, approvedOnly = true): Promise<PlacePackage> {
  const place = await getPlace(id);
  if (!place) throw new PlaceNotFoundError();
  if (place.status !== "ready") throw new PlaceStateError("This place is not ready yet");

  const manifest = await getJson<Manifest>(`places/${id}/pkg/manifest.json`);
  if (!manifest || !Array.isArray(manifest.rungs) || manifest.rungs.length === 0) {
    throw new PlaceStateError("This place has no 3D package yet");
  }

  const [rungs, hotspots, sources, narrations] = await Promise.all([
    Promise.all(
      manifest.rungs.map(async (rung) => ({
        ...rung,
        url: await signedGetUrl(`places/${id}/pkg/${rung.file}`),
      }))
    ),
    getJson<Hotspot[]>(contentKey(id, "hotspots")),
    getJson<Source[]>(contentKey(id, "sources")),
    readNarrations(id, approvedOnly),
  ]);

  return {
    meta: {
      id: place.id,
      name: place.name,
      status: place.status,
      orientation_euler_deg: place.orientation_euler_deg ?? [0, 0, 0],
    },
    manifest: { ...manifest, rungs },
    hotspots: hotspots ?? [],
    sources: sources ?? [],
    narrations,
  };
}
