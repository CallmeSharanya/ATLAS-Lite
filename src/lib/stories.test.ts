import { test } from "node:test";
import assert from "node:assert/strict";
import { displayLabel, editStory, reviewStory, storyFromDraft, storyStatus, visibleStories, type Story } from "./stories.ts";

const base: Story = {
  id: "00000000-0000-0000-0000-000000000000",
  label: "documented",
  title: "Main doorway",
  text: "Carved in the 12th century.",
  position: [0, 1, 2],
  view: "splat",
  source: "https://example.org/page",
};

test("stories saved before review existed count as pending", () => {
  assert.equal(storyStatus({}), "pending");
  assert.equal(storyStatus({ status: "approved" }), "approved");
});

test("pending stories show as unverified whatever label was chosen", () => {
  assert.equal(displayLabel({ ...base, status: "pending" }), "unverified");
  assert.equal(displayLabel(base), "unverified");
  assert.equal(displayLabel({ ...base, status: "approved" }), "documented");
});

test("rejected stories are hidden from visitors", () => {
  const stories = [{ ...base, status: "rejected" as const }, { ...base, id: "b" }, { ...base, id: "c", status: "approved" as const }];
  assert.deepEqual(visibleStories(stories).map((story) => story.id), ["b", "c"]);
});

test("review needs a decision and a reviewer", () => {
  assert.throws(() => reviewStory(base, "maybe", "Asha", "", "now"), /approved/);
  assert.throws(() => reviewStory(base, "approved", "  ", "", "now"), /reviewer/);
  const approved = reviewStory(base, "approved", " Asha ", "", "2026-12-02T00:00:00Z");
  assert.equal(approved.status, "approved");
  assert.equal(approved.reviewer, "Asha");
  assert.equal(approved.reviewed_at, "2026-12-02T00:00:00Z");
});

test("a documented story without a source cannot be approved, but can be rejected", () => {
  const noSource = { ...base, source: undefined };
  assert.throws(() => reviewStory(noSource, "approved", "Asha", "", "now"), /source/);
  assert.equal(reviewStory(noSource, "rejected", "Asha", "Off topic", "now").review_note, "Off topic");
});

test("a Gemini draft becomes one story, documented only with a checked link", () => {
  const draft = storyFromDraft([
    { text: "Built in 1500.", label: "unverified", proposed: [] },
    { text: "Restored in 1990.", label: "documented", proposed: [{ url: "https://asi.nic.in/x" }] },
  ]);
  assert.equal(draft.text, "Built in 1500. Restored in 1990.");
  assert.equal(draft.label, "documented");
  assert.equal(draft.source, "https://asi.nic.in/x");
  assert.equal(storyFromDraft([{ text: "A local tale.", label: "documented", proposed: [] }]).label, "unverified");
});

test("an admin edit changes only the given fields and keeps the rules", () => {
  const edited = editStory(base, { title: " Main gate ", label: "oral_tradition", source: "" }, "2026-12-02T00:00:00Z");
  assert.equal(edited.title, "Main gate");
  assert.equal(edited.text, base.text);
  assert.equal(edited.label, "oral_tradition");
  assert.equal(edited.source, undefined);
  assert.equal(edited.edited_at, "2026-12-02T00:00:00Z");
  assert.equal(edited.status, base.status);
});

test("an admin edit cannot leave a broken story", () => {
  assert.throws(() => editStory(base, { title: "" }, "now"), /title/);
  assert.throws(() => editStory(base, { source: "" }, "now"), /source/);
  assert.throws(() => editStory(base, { source: "javascript:alert(1)" }, "now"), /web link/);
  assert.throws(() => editStory(base, { label: "rumour" }, "now"), /label/);
  assert.throws(() => editStory({ ...base, label: "unverified" }, { text: " " }, "now"), /narration/);
});
