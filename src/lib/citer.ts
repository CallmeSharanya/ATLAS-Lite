/**
 * Pure helpers for the admin source tools (no imports, so `npm test` can run
 * them directly):
 * - Add from link: read a page's title and pick a source type.
 * - Find sources: read text, citations and search suggestions from a Gemini
 *   Interactions API response.
 * - Suggest: build the prompt and check the model's answer, keeping only
 *   labels and source ids that are allowed.
 */

import type { ClaimLabel, Source, SourceType } from "./narration.ts";

// ---------------------------------------------------------------- Add from link

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z#0-9]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole);
}

function metaContent(html: string, key: string): string | null {
  // <meta property="og:title" content="..."> in either attribute order.
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i"),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]?.trim()) return match[1];
  }
  return null;
}

export type PageInfo = { title: string; site: string };

/** Title and site name of an HTML page (og: tags first, then <title>). */
export function extractPageInfo(html: string, url: string): PageInfo {
  const host = new URL(url).hostname.replace(/^www\./, "");
  const rawTitle = metaContent(html, "og:title") ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const title = decodeEntities(rawTitle).replace(/\s+/g, " ").trim().slice(0, 300);
  const site = decodeEntities(metaContent(html, "og:site_name") ?? host).trim().slice(0, 120);
  return { title: title || host, site };
}

/** A sensible default type from the address; the admin can change it. */
export function guessSourceType(url: string): SourceType {
  const host = new URL(url).hostname;
  if (/(^|\.)archive\.org$/.test(host) || /gazetteer/i.test(url)) return "archival";
  return "publication";
}

/** True for loopback, private, link-local and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const address = mapped ? mapped[1] : ip;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(address);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const lower = address.toLowerCase();
  return (
    lower === "::" ||
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe8") ||
    lower.startsWith("fe9") ||
    lower.startsWith("fea") ||
    lower.startsWith("feb")
  );
}

// ---------------------------------------------------------------- Gemini responses

export type Citation = { url: string; title: string };

export type InteractionResult = {
  text: string;
  citations: Citation[];
  /** Google's search-suggestion HTML, which must be shown with grounded results. */
  searchSuggestionsHtml: string[];
};

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Read an Interactions API response: text and url_citation annotations from
 * model_output steps, and search_suggestions from google_search_result steps.
 */
export function extractInteraction(response: unknown): InteractionResult {
  const result: InteractionResult = { text: "", citations: [], searchSuggestionsHtml: [] };
  const steps = isJson(response) && Array.isArray(response.steps) ? response.steps : [];
  const seen = new Set<string>();

  for (const step of steps) {
    if (!isJson(step)) continue;
    if (step.type === "model_output" && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (!isJson(block) || typeof block.text !== "string") continue;
        result.text += block.text;
        const annotations = Array.isArray(block.annotations) ? block.annotations : [];
        for (const note of annotations) {
          if (!isJson(note) || note.type !== "url_citation" || typeof note.url !== "string") continue;
          if (!/^https?:\/\//i.test(note.url) || seen.has(note.url)) continue;
          seen.add(note.url);
          result.citations.push({
            url: note.url,
            title: typeof note.title === "string" && note.title.trim() ? note.title.trim() : note.url,
          });
        }
      }
    }
    if (step.type === "google_search_result" && Array.isArray(step.result)) {
      for (const item of step.result) {
        if (isJson(item) && typeof item.search_suggestions === "string" && item.search_suggestions.trim()) {
          result.searchSuggestionsHtml.push(item.search_suggestions);
        }
      }
    }
  }
  result.text = result.text.trim();
  return result;
}

// ---------------------------------------------------------------- Suggest

export type ClaimSuggestion = {
  /** 0-based claim index. */
  claim: number;
  label: ClaimLabel;
  source_ids: string[];
  reason: string;
};

const LABELS: ClaimLabel[] = ["documented", "oral_tradition", "unverified"];

/** Prompt asking the model to match claims to the given sources only. */
export function buildSuggestPrompt(placeName: string, claims: string[], sources: Source[]): string {
  const sourceLines = sources
    .map((s) => `- id "${s.id}" (${s.type}): ${s.title}${s.uri_or_note ? ` — ${s.uri_or_note}` : ""}`)
    .join("\n");
  const claimLines = claims.map((text, index) => `${index + 1}. ${text}`).join("\n");
  return [
    `You help label claims in a narration about the heritage site "${placeName}".`,
    "For each claim, choose ONE label:",
    '- "documented": supported by a written source (archival or publication) in the list',
    '- "oral_tradition": supported by an interview or community source in the list',
    '- "unverified": no source in the list supports it',
    "Use ONLY the source ids listed below. Never invent sources. If unsure, use unverified with no sources.",
    "Judge only from the source titles and notes given; say so in the reason when that is thin.",
    "",
    "Sources:",
    sourceLines || "(none)",
    "",
    "Claims:",
    claimLines,
    "",
    'Answer with JSON only, no other text: {"suggestions":[{"claim":1,"label":"...","source_ids":["..."],"reason":"one short sentence"}]}',
  ].join("\n");
}

/**
 * Parse the model's JSON and keep only valid suggestions: known claim numbers,
 * allowed labels and source ids that exist. Labels are corrected so they match
 * the sources kept (a claim with no remaining source becomes unverified).
 */
export function parseSuggestions(
  text: string,
  claimCount: number,
  sources: Pick<Source, "id" | "type">[]
): ClaimSuggestion[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  const items = isJson(parsed) && Array.isArray(parsed.suggestions) ? parsed.suggestions : [];
  const known = new Map(sources.map((s) => [s.id, s.type]));
  const output: ClaimSuggestion[] = [];
  const done = new Set<number>();

  for (const item of items) {
    if (!isJson(item)) continue;
    const claim = Number(item.claim) - 1;
    if (!Number.isInteger(claim) || claim < 0 || claim >= claimCount || done.has(claim)) continue;
    const ids = (Array.isArray(item.source_ids) ? item.source_ids : [])
      .filter((id): id is string => typeof id === "string" && known.has(id))
      .filter((id, index, all) => all.indexOf(id) === index);
    let label: ClaimLabel = LABELS.includes(item.label as ClaimLabel) ? (item.label as ClaimLabel) : "unverified";
    if (ids.length === 0) label = "unverified";
    done.add(claim);
    output.push({
      claim,
      label,
      source_ids: label === "unverified" ? [] : ids,
      reason: typeof item.reason === "string" ? item.reason.slice(0, 300) : "",
    });
  }
  return output.sort((a, b) => a.claim - b.claim);
}

// ---------------------------------------------------------------- Drafts (hotspots and narration)

/** First {...} object in a model answer, or null. */
function parseJsonObject(text: string): Json | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return isJson(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const LANGUAGE_NAMES: Record<string, string> = { en: "English", hi: "Hindi", kn: "Kannada" };

export type HotspotIdea = { label: string; look_for: string };

/** Prompt for features worth a hotspot at a heritage site. */
export function buildHotspotPrompt(placeName: string, existingLabels: string[], count: number): string {
  return [
    `A visitor explores a 3D scan of the heritage site "${placeName}" on a phone.`,
    `Suggest up to ${count} features of this kind of site that are worth a tappable hotspot`,
    "(for example an entrance, a carving, an inscription, a shrine, a pillar, a tank).",
    "Only suggest things that are likely visible in a scan of the site itself.",
    existingLabels.length ? `Already used, do not repeat: ${existingLabels.join("; ")}.` : "",
    "Labels: 1 to 4 words. look_for: one short sentence telling the editor what to look for in the scan.",
    'Answer with JSON only: {"hotspots":[{"label":"...","look_for":"..."}]}',
  ]
    .filter(Boolean)
    .join("\n");
}

/** Keep valid, new, short labels. */
export function parseHotspotIdeas(text: string, existingLabels: string[], max: number): HotspotIdea[] {
  const parsed = parseJsonObject(text);
  const items = parsed && Array.isArray(parsed.hotspots) ? parsed.hotspots : [];
  const seen = new Set(existingLabels.map((label) => label.trim().toLowerCase()));
  const ideas: HotspotIdea[] = [];
  for (const item of items) {
    if (!isJson(item) || typeof item.label !== "string") continue;
    const label = item.label.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    ideas.push({ label, look_for: typeof item.look_for === "string" ? item.look_for.trim().slice(0, 200) : "" });
    if (ideas.length >= max) break;
  }
  return ideas;
}

export type ProposedSource = { url: string; title: string };
export type DraftClaim = { text: string; label: ClaimLabel; proposed: ProposedSource[] };

/** Prompt for a short narration with sources the model believes exist. */
export function buildDraftPrompt(placeName: string, hotspotLabel: string, language: string): string {
  const languageName = LANGUAGE_NAMES[language] ?? language;
  return [
    `Write a short narration for the hotspot "${hotspotLabel}" at the heritage site "${placeName}".`,
    `Write the claim texts in ${languageName}. Use 2 to 5 claims, one plain sentence each, for a general visitor.`,
    "For each claim give a label:",
    '- "documented" only if you know a specific, real, publicly accessible web page that states it',
    '- "unverified" for everything else, including local stories and anything you are unsure of',
    'Never use "oral_tradition": that label needs an interview a person records on site.',
    "For documented claims give 1 or 2 source URLs you are confident exist (official, academic,",
    "government or museum pages preferred). Never guess or construct URLs; if unsure, use unverified with no URLs.",
    "Prefer fewer, accurate claims over more claims.",
    'Answer with JSON only: {"claims":[{"text":"...","label":"documented","sources":[{"url":"https://...","title":"..."}]}]}',
  ].join("\n");
}

/** Parse a narration draft: up to 5 claims, allowed labels, http(s) URLs only. */
export function parseDraft(text: string): DraftClaim[] {
  const parsed = parseJsonObject(text);
  const items = parsed && Array.isArray(parsed.claims) ? parsed.claims : [];
  const claims: DraftClaim[] = [];
  for (const item of items) {
    if (!isJson(item) || typeof item.text !== "string" || !item.text.trim()) continue;
    const proposed = (Array.isArray(item.sources) ? item.sources : [])
      .filter((source): source is Json => isJson(source) && typeof source.url === "string")
      .map((source) => ({
        url: String(source.url).trim(),
        title: typeof source.title === "string" ? source.title.trim().slice(0, 300) : "",
      }))
      .filter((source) => /^https?:\/\/[^\s]+$/i.test(source.url))
      .slice(0, 2);
    claims.push({
      text: item.text.trim().slice(0, 1000),
      label: item.label === "documented" && proposed.length ? "documented" : "unverified",
      proposed,
    });
    if (claims.length >= 5) break;
  }
  return claims;
}

/** Visible text of an HTML page, lower-cased, without scripts and styles. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .toLowerCase();
}

const STOPWORDS = new Set(
  "about above after again also among another because been before being built century could during every first from have into known large later many most near other over same since some such than that their there these they this those through under until very were what when where which while with within would years".split(" ")
);

/** Distinctive words (5+ letters, not common words) from the given texts. */
export function keywords(...texts: string[]): string[] {
  const words = texts
    .join(" ")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 5 && !STOPWORDS.has(word));
  return [...new Set(words)];
}

/** True when the page text contains at least `min` of the keywords. */
export function pageMentions(pageText: string, words: string[], min = 2): boolean {
  const needed = Math.min(min, words.length);
  if (needed === 0) return false;
  return words.filter((word) => pageText.includes(word)).length >= needed;
}
