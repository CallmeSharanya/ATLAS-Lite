/**
 * POST /api/places/{id}/stories/suggest (anyone)
 *
 * Gemini help for contributors. Nothing is saved.
 * - {mode: "ideas"}: features worth a story at this place -> {ideas: [{label, look_for}]}
 * - {mode: "draft", title}: a short story for that spot -> {text, label, source?, dropped}
 *   Every link Gemini proposes is opened on the server and kept only if the
 *   page exists and mentions the topic; with no working link the draft is
 *   labelled unverified. The contributor edits it, and an admin still reviews it.
 * - {mode: "sources", title, text}: where the narration can be checked (Gemini
 *   grounded with Google Search) -> {text, citations, searchSuggestionsHtml}.
 *   Shown to the contributor only, never stored (Gemini API terms); they open a
 *   page and paste its address as the source if it really supports the text.
 */

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { buildDraftPrompt, buildHotspotPrompt, keywords, parseDraft, parseHotspotIdeas } from "@/lib/citer";
import { askGemini } from "@/lib/gemini";
import { verifyProposedSource } from "@/lib/linkPreview";
import { getPlace, PlaceInputError, PlaceNotFoundError } from "@/lib/places";
import { readStories, storyViewFor } from "@/lib/storyStore";
import { storyFromDraft, visibleStories } from "@/lib/stories";

export const runtime = "nodejs";

const MAX_IDEAS = 6;

/** The http(s) URLs in Gemini's JSON reply (tolerates code fences or extra text). */
function proposedUrls(reply: string): string[] {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  let items: unknown = [];
  try {
    items = JSON.parse(start >= 0 && end > start ? reply.slice(start, end + 1) : "[]");
  } catch {
    items = [];
  }
  const urls = (Array.isArray(items) ? items : [])
    .map((item) => (item && typeof item === "object" && "url" in item ? String((item as { url: unknown }).url) : ""))
    .filter((url) => /^https?:\/\//.test(url));
  return [...new Set(urls)];
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const view = await storyViewFor(id);
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    const body = await request.json();

    if (body?.mode === "ideas") {
      const existing = visibleStories(await readStories(id, view)).map((story) => story.title);
      const result = await askGemini(buildHotspotPrompt(place.name, existing, MAX_IDEAS));
      const ideas = parseHotspotIdeas(result.text, existing, MAX_IDEAS);
      if (ideas.length === 0) throw new PlaceInputError("Gemini did not return usable ideas. Try again.");
      return NextResponse.json({ ideas }, { headers: { "cache-control": "no-store" } });
    }

    if (body?.mode === "draft") {
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 100) : "";
      if (!title) throw new PlaceInputError("Give the spot a title first, then ask for a draft.");
      const result = await askGemini(buildDraftPrompt(place.name, title, "en"));
      const draft = parseDraft(result.text);
      if (draft.length === 0) throw new PlaceInputError("Gemini did not return a usable draft. Try again.");
      const words = keywords(place.name, title);
      let dropped = 0;
      const claims = await Promise.all(
        draft.map(async (claim) => {
          const checked = await Promise.all(claim.proposed.map((source) => verifyProposedSource(source.url, words)));
          const proposed = checked.filter((source) => source !== null);
          dropped += claim.proposed.length - proposed.length;
          return { text: claim.text, label: claim.label, proposed };
        })
      );
      return NextResponse.json({ ...storyFromDraft(claims), dropped }, { headers: { "cache-control": "no-store" } });
    }

    if (body?.mode === "sources") {
      const title = typeof body.title === "string" ? body.title.trim().slice(0, 100) : "";
      const text = typeof body.text === "string" ? body.text.trim().slice(0, 900) : "";
      if (!title && !text) throw new PlaceInputError("Write a title or the narration first, then search for sources.");
      const prompt = [
        `Heritage site: "${place.name}".`,
        `Spot: "${title}".`,
        text ? `Claim: "${text}"` : "Find reliable information about this spot.",
        "Search the web for reliable sources that confirm or contradict this.",
        "Prefer the Archaeological Survey of India, state archaeology departments, gazetteers,",
        "inscription volumes, academic papers and museum or university pages over blogs.",
        "In 2 to 4 short sentences, say whether it is supported, contradicted or unclear,",
        "and what the best sources say. Do not make up facts that are not in the sources.",
      ].join("\n");
      try {
        const result = await askGemini(prompt, { search: true });
        return NextResponse.json({ ...result, checked: [] }, { headers: { "cache-control": "no-store" } });
      } catch {
        // Google Search grounding is unavailable (e.g. free-plan quota). Fall back to links
        // Gemini proposes, each opened here and kept only if the page exists and is on topic.
        const spot = title || text.slice(0, 100);
        const result = await askGemini(
          [
            `Heritage site: "${place.name}". Spot: "${spot}".`,
            text ? `Narration to support: "${text}"` : "",
            "List up to 8 real, existing web pages with reliable information about this spot or this site:",
            "the site's official website and its pages, the Archaeological Survey of India, state or city tourism",
            "departments, Wikipedia, newspapers, academic, museum or university pages. Only give URLs you are confident exist.",
            'Reply with JSON only: [{"url": "https://...", "title": "..."}]',
          ].join("\n")
        );
        const urls = proposedUrls(result.text).slice(0, 8);
        // On topic: the page mentions the site (or the spot) by name.
        const words = keywords(place.name, spot);
        const checked = (await Promise.all(urls.map((url) => verifyProposedSource(url, words, 1)))).filter((page) => page !== null);
        return NextResponse.json(
          {
            text: checked.length
              ? "Web search is unavailable right now, so these are pages Gemini suggested. Each one was opened and mentions this place, but read it to check it supports your narration before using it."
              : "Web search is unavailable right now and none of the pages Gemini suggested could be confirmed. Search the web yourself and paste a page's address.",
            citations: [],
            searchSuggestionsHtml: [],
            checked: checked.map((page) => ({ url: page.url, title: page.title || page.site })),
          },
          { headers: { "cache-control": "no-store" } }
        );
      }
    }

    throw new PlaceInputError('Ask for "ideas", a "draft" or "sources".');
  } catch (error) {
    return errorResponse(error, "Unable to get suggestions");
  }
}
