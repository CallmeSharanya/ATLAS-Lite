import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDraftPrompt,
  buildHotspotPrompt,
  htmlToText,
  keywords,
  pageMentions,
  parseDraft,
  parseHotspotIdeas,
} from "./citer.ts";

test("parseHotspotIdeas keeps new, short labels up to the limit", () => {
  const text = '```json\n{"hotspots":[' +
    '{"label":"Main entrance","look_for":"The tall gateway"},' +
    '{"label":"main entrance","look_for":"duplicate"},' +
    '{"label":"Carved pillar","look_for":"Pillars in the hall"},' +
    '{"label":"","look_for":"empty"},' +
    '{"label":"Temple tank"}]}\n```';
  assert.deepEqual(parseHotspotIdeas(text, ["Carved pillar"], 5), [
    { label: "Main entrance", look_for: "The tall gateway" },
    { label: "Temple tank", look_for: "" },
  ]);
  assert.equal(parseHotspotIdeas(text, [], 1).length, 1);
  assert.deepEqual(parseHotspotIdeas("no json here", [], 5), []);
});

test("parseDraft keeps documented only with a source and drops bad URLs", () => {
  const text = JSON.stringify({
    claims: [
      { text: "Built in the 14th century.", label: "documented", sources: [{ url: "https://whc.unesco.org/en/list/241/", title: "UNESCO" }] },
      { text: "Documented without a link.", label: "documented", sources: [] },
      { text: "Locals say it is haunted.", label: "oral_tradition", sources: [{ url: "javascript:alert(1)" }] },
      { text: "   ", label: "documented" },
    ],
  });
  assert.deepEqual(parseDraft(text), [
    { text: "Built in the 14th century.", label: "documented", proposed: [{ url: "https://whc.unesco.org/en/list/241/", title: "UNESCO" }] },
    { text: "Documented without a link.", label: "unverified", proposed: [] },
    { text: "Locals say it is haunted.", label: "unverified", proposed: [] },
  ]);
});

test("parseDraft caps claims at five", () => {
  const claims = Array.from({ length: 8 }, (_, i) => ({ text: `Claim ${i}`, label: "unverified" }));
  assert.equal(parseDraft(JSON.stringify({ claims })).length, 5);
});

test("htmlToText strips scripts, tags and entities", () => {
  assert.equal(
    htmlToText("<script>var x=1</script><h1>Virupaksha&nbsp;Temple</h1><p>Hampi &amp; more</p>"),
    " virupaksha temple hampi & more "
  );
});

test("keywords and pageMentions", () => {
  const words = keywords("Virupaksha Temple", "Hampi", "It was built in the 7th century");
  assert.deepEqual(words, ["virupaksha", "temple", "hampi"]);
  assert.equal(pageMentions("the virupaksha temple at hampi", words), true);
  assert.equal(pageMentions("a page about cats and dogs", words), false);
  assert.equal(pageMentions("anything", []), false);
});

test("prompts carry the place, hotspot and language", () => {
  assert.match(buildHotspotPrompt("Old Fort", ["Gate"], 6), /"Old Fort"[\s\S]*up to 6[\s\S]*do not repeat: Gate/);
  const draft = buildDraftPrompt("Old Fort", "Main gate", "kn");
  assert.match(draft, /"Main gate"[\s\S]*"Old Fort"/);
  assert.match(draft, /in Kannada/);
  assert.match(draft, /Never guess or construct URLs/);
});
