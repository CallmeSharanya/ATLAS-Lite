/**
 * Spoken narration for hotspots added on the view. The worker reads
 * "<title>. <text>" with gTTS and saves it as
 * places/<id>/content/stories/<story-id>.narration.<fingerprint>.mp3.
 * The fingerprint comes from the title and text, so an edit makes the old
 * audio stale and the worker makes new audio. worker/storage_ops.py
 * (story_narration_fingerprint) must compute the same value.
 */

import { createHash } from "node:crypto";

/** Voice the worker uses (gTTS Indian English, female). Changing it remakes all narration audio. */
export const NARRATION_VOICE = "en-IN";

export function narrationFingerprint(story: { title: string; text: string }): string {
  return createHash("sha256").update(story.title + "\n" + story.text + "\n" + NARRATION_VOICE, "utf8").digest("hex").slice(0, 16);
}

/** File name (inside the place's stories folder) of the audio for the story as it is now. */
export function narrationFile(story: { id: string; title: string; text: string }): string {
  return `${story.id}.narration.${narrationFingerprint(story)}.mp3`;
}
