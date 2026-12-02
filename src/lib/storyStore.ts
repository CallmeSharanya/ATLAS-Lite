/**
 * Reading and writing community stories in S3:
 * places/<id>/content/stories/<story-id>.json (+ .audio for a recording).
 */

import { checkPlaceId } from "./api";
import { getPlace, PlaceNotFoundError, PlaceStateError } from "./places";
import { getJson, listAllKeys, putJson } from "./s3";
import type { Story, StoryView } from "./stories";

export const STORY_ID_RE = /^[0-9a-f-]{36}$/;

export function storyPrefix(id: string): string {
  return `places/${id}/content/stories/`;
}

/** Which viewer a ready place uses, so a story's position matches it. */
export async function storyViewFor(id: string): Promise<StoryView> {
  checkPlaceId(id);
  const place = await getPlace(id);
  if (!place) throw new PlaceNotFoundError();
  if (place.status !== "ready" && !place.pending_refinement) throw new PlaceStateError("This scene is still processing.");
  const manifest = await getJson<{ kind?: string; rungs?: unknown[] }>(`places/${id}/pkg/${place.manifest_file ?? "manifest.json"}`);
  if (manifest?.kind === "mesh" || manifest?.kind === "panorama") return manifest.kind;
  if (!manifest?.kind && Array.isArray(manifest?.rungs) && manifest.rungs.length > 0) return "splat";
  throw new PlaceStateError("Stories are available on scans, generated models and panoramas.");
}

/** Every story saved for this place and viewer, oldest first. */
export async function readStories(id: string, view: StoryView): Promise<Story[]> {
  const keys = (await listAllKeys(storyPrefix(id))).filter((key) => key.endsWith(".json"));
  const stories: Story[] = [];
  for (let index = 0; index < keys.length; index += 25) {
    const batch = await Promise.all(keys.slice(index, index + 25).map((key) => getJson<Story>(key)));
    stories.push(...batch.filter((story): story is Story => story?.view === view));
  }
  return stories.sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
}

export async function getStory(id: string, storyId: string): Promise<Story | null> {
  if (!STORY_ID_RE.test(storyId)) return null;
  return getJson<Story>(storyPrefix(id) + storyId + ".json");
}

export async function saveStory(id: string, story: Story): Promise<void> {
  await putJson(storyPrefix(id) + story.id + ".json", story);
}
