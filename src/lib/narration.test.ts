import assert from "node:assert/strict";
import test from "node:test";
import {
  parseHotspots,
  parseNarration,
  parseSources,
  validateNarration,
  type Narration,
  type Source,
} from "./narration.ts";

const sources: Source[] = [
  {
    id: "S1",
    type: "publication",
    title: "Survey report",
    uri_or_note: "Library shelf 4",
    license_or_permission: "Citation",
    retrieved_on: "2026-10-01",
  },
];

function narration(overrides: Partial<Narration> = {}): Narration {
  return {
    hotspot_id: "h1",
    language: "en",
    status: "approved",
    reviewer: "A. Student",
    claims: [
      { text: "The arch is original.", label: "documented", source_ids: ["S1"] },
      { text: "Its date is unknown.", label: "unverified", source_ids: [] },
    ],
    ...overrides,
  };
}

test("a correct approved narration has no errors", () => {
  assert.deepEqual(validateNarration(narration(), sources), []);
});

test("approval needs a reviewer", () => {
  const errors = validateNarration(narration({ reviewer: "  " }), sources);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /reviewer/);
});

test("approval needs at least one claim", () => {
  const errors = validateNarration(narration({ claims: [] }), sources);
  assert.match(errors.join(" "), /at least one claim/);
});

test("a missing or unknown label is rejected", () => {
  const bad = narration({
    claims: [{ text: "Something", label: "rumour" as never, source_ids: [] }],
  });
  assert.match(validateNarration(bad, sources).join(" "), /needs a label/);
});

test("documented and oral tradition claims need a source", () => {
  for (const label of ["documented", "oral_tradition"] as const) {
    const bad = narration({ claims: [{ text: "Something", label, source_ids: [] }] });
    assert.match(validateNarration(bad, sources).join(" "), /needs at least one source/);
  }
});

test("unverified claims may have no source", () => {
  const ok = narration({ claims: [{ text: "Maybe", label: "unverified", source_ids: [] }] });
  assert.deepEqual(validateNarration(ok, sources), []);
});

test("a source id must exist in sources.json", () => {
  const bad = narration({
    claims: [{ text: "Something", label: "documented", source_ids: ["S9"] }],
  });
  assert.match(validateNarration(bad, sources).join(" "), /unknown source "S9"/);
});

test("a draft with problems is reported but reviewer rules only apply on approval", () => {
  const draft = narration({ status: "draft", reviewer: "", claims: [] });
  assert.deepEqual(validateNarration(draft, sources), []);
});

test("parseNarration rejects a bad shape and defaults to draft", () => {
  assert.throws(() => parseNarration("text", "h1", "en"), /JSON object/);
  assert.throws(() => parseNarration({ claims: "x" }, "h1", "en"), /claims must be a list/);
  assert.equal(parseNarration({ claims: [] }, "h1", "en").status, "draft");
});

test("parseHotspots checks ids, labels and positions", () => {
  assert.deepEqual(parseHotspots([{ id: "h1", label: "Arch", position: [1, 2, 3] }]), [
    { id: "h1", label: "Arch", position: [1, 2, 3] },
  ]);
  assert.throws(() => parseHotspots([{ id: "h 1", label: "Arch", position: [1, 2, 3] }]), /id/);
  assert.throws(() => parseHotspots([{ id: "h1", label: "", position: [1, 2, 3] }]), /label/);
  assert.throws(() => parseHotspots([{ id: "h1", label: "Arch", position: [1, 2] }]), /three numbers/);
  assert.throws(
    () =>
      parseHotspots([
        { id: "h1", label: "A", position: [0, 0, 0] },
        { id: "h1", label: "B", position: [0, 0, 0] },
      ]),
    /used twice/
  );
});

test("parseSources checks the type", () => {
  assert.throws(() => parseSources([{ ...sources[0], type: "blog" }]), /type must be/);
  assert.equal(parseSources(sources).length, 1);
});
