/**
 * Reading and writing community stories in S3:
 * places/<id>/content/stories/<story-id>.json (+ .audio for a recording).
 */

import { checkPlaceId } from "./api";
import { getPlace, PlaceNotFoundError, PlaceStateError } from "./places";
import { getJson, listAllKeys, putJson } from "./s3";
import type { Story, StoryView } from "./stories";
import { narrationFile } from "./storyAudio";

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

/** Marks which stories have spoken narration (made by the worker) for their current text. */
function markNarration(id: string, stories: Story[], keys: string[]): Story[] {
  const files = new Set(keys);
  return stories.map((story) => {
    const { narration_audio: _ignored, ...saved } = story;
    return files.has(storyPrefix(id) + narrationFile(story)) ? { ...saved, narration_audio: true } : saved;
  });
}

/** The S3 key of a story's spoken narration, if the worker has made it for the current text. */
export async function narrationKey(id: string, story: Story): Promise<string | null> {
  const key = storyPrefix(id) + narrationFile(story);
  return (await listAllKeys(key)).includes(key) ? key : null;
}

/** One story with its narration flag, after it was changed. */
export async function withNarration(id: string, story: Story): Promise<Story> {
  return markNarration(id, [story], await listAllKeys(storyPrefix(id) + story.id + "."))[0];
}

/** Every story saved for this place and viewer, oldest first. */
export async function readStories(id: string, view: StoryView): Promise<Story[]> {
  const all = await listAllKeys(storyPrefix(id));
  const keys = all.filter((key) => key.endsWith(".json"));
  const stories: Story[] = [];
  for (let index = 0; index < keys.length; index += 25) {
    const batch = await Promise.all(keys.slice(index, index + 25).map((key) => getJson<Story>(key)));
    stories.push(...batch.filter((story): story is Story => story?.view === view));
  }
  return markNarration(id, stories, all).sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
}

export async function getStory(id: string, storyId: string): Promise<Story | null> {
  if (!STORY_ID_RE.test(storyId)) return null;
  return getJson<Story>(storyPrefix(id) + storyId + ".json");
}

export async function saveStory(id: string, story: Story): Promise<void> {
  const { narration_audio: _computed, ...saved } = story;
  await putJson(storyPrefix(id) + story.id + ".json", saved);
}
