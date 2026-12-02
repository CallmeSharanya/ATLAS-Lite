import { test } from "node:test";
import assert from "node:assert/strict";
import { narrationFile, narrationFingerprint } from "./storyAudio.ts";

test("narration fingerprint matches the worker's (same value in worker/test_storage_ops.py)", () => {
  assert.equal(narrationFingerprint({ title: "Main doorway", text: "Carved in the 12th century." }), "8fc5e3bc2d9aa1b8");
});

test("editing the title or text changes the narration file", () => {
  const story = { id: "s1", title: "Main doorway", text: "Carved in the 12th century." };
  assert.equal(narrationFile(story), "s1.narration.8fc5e3bc2d9aa1b8.mp3");
  assert.notEqual(narrationFile({ ...story, text: "Carved in the 13th century." }), narrationFile(story));
  assert.notEqual(narrationFile({ ...story, title: "Main gate" }), narrationFile(story));
});
