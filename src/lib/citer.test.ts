import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSuggestPrompt,
  extractInteraction,
  extractPageInfo,
  guessSourceType,
  isPrivateAddress,
  parseSuggestions,
} from "./citer.ts";

test("extractPageInfo prefers og:title and decodes entities", () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Hampi &amp; its temples">
    <meta content="ASI" property="og:site_name"></head></html>`;
  assert.deepEqual(extractPageInfo(html, "https://www.asi.nic.in/x"), {
    title: "Hampi & its temples",
    site: "ASI",
  });
});

test("extractPageInfo falls back to <title> and the host", () => {
  const info = extractPageInfo("<title>\n  Old   Fort </title>", "https://www.example.org/a");
  assert.deepEqual(info, { title: "Old Fort", site: "example.org" });
  assert.equal(extractPageInfo("<p>no title</p>", "https://example.org").title, "example.org");
});

test("guessSourceType", () => {
  assert.equal(guessSourceType("https://archive.org/details/epigraphia"), "archival");
  assert.equal(guessSourceType("https://asi.nic.in/page"), "publication");
});

test("isPrivateAddress blocks internal addresses", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.0.6", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "100.64.0.1"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "142.250.183.14", "2404:6800:4007::200e"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test("extractInteraction reads text, citations and search suggestions", () => {
  const response = {
    steps: [
      { type: "google_search_call", arguments: { queries: ["hampi"] } },
      { type: "google_search_result", call_id: "1", result: [{ search_suggestions: "<div>chips</div>" }] },
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: "Built in the 15th century.",
            annotations: [
              { type: "url_citation", url: "https://a.example/x", title: "a.example", start_index: 0, end_index: 26 },
              { type: "url_citation", url: "https://a.example/x", title: "dup", start_index: 0, end_index: 5 },
              { type: "url_citation", url: "javascript:alert(1)", title: "bad" },
            ],
          },
        ],
      },
    ],
  };
  assert.deepEqual(extractInteraction(response), {
    text: "Built in the 15th century.",
    citations: [{ url: "https://a.example/x", title: "a.example" }],
    searchSuggestionsHtml: ["<div>chips</div>"],
  });
  assert.deepEqual(extractInteraction(null), { text: "", citations: [], searchSuggestionsHtml: [] });
});

const sources = [
  { id: "S1", type: "publication" as const },
  { id: "S2", type: "interview" as const },
];

test("parseSuggestions keeps only known claims and source ids", () => {
  const text = 'Sure! {"suggestions":[' +
    '{"claim":1,"label":"documented","source_ids":["S1","S9","S1"],"reason":"Title matches"},' +
    '{"claim":2,"label":"oral_tradition","source_ids":["S2"],"reason":"Interview"},' +
    '{"claim":7,"label":"documented","source_ids":["S1"]}]}';
  assert.deepEqual(parseSuggestions(text, 2, sources), [
    { claim: 0, label: "documented", source_ids: ["S1"], reason: "Title matches" },
    { claim: 1, label: "oral_tradition", source_ids: ["S2"], reason: "Interview" },
  ]);
});

test("parseSuggestions turns unsupported labels into unverified", () => {
  const text = '{"suggestions":[{"claim":1,"label":"documented","source_ids":["S404"]},{"claim":2,"label":"rumour","source_ids":["S1"]}]}';
  assert.deepEqual(
    parseSuggestions(text, 2, sources).map((s) => [s.label, s.source_ids]),
    [["unverified", []], ["unverified", []]]
  );
  assert.deepEqual(parseSuggestions("not json", 2, sources), []);
});

test("buildSuggestPrompt lists sources and numbered claims", () => {
  const prompt = buildSuggestPrompt("Old Fort", ["Built in 1500."], [
    { id: "S1", type: "publication", title: "Survey", uri_or_note: "", license_or_permission: "", retrieved_on: "" },
  ]);
  assert.match(prompt, /id "S1" \(publication\): Survey/);
  assert.match(prompt, /1\. Built in 1500\./);
  assert.match(prompt, /Never invent sources/);
});
