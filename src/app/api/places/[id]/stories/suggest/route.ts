/**
 * POST /api/places/{id}/stories/suggest (anyone)
 *
 * Gemini help for contributors. Nothing is saved.
 * - {mode: "ideas"}: features worth a story at this place -> {ideas: [{label, look_for}]}
 * - {mode: "draft", title}: a short story for that spot -> {text, label, source?, dropped}
 *   Every link Gemini proposes is opened on the server and kept only if the
 *   page exists and mentions the topic; with no working link the draft is
 *   labelled unverified. The contributor edits it, and an admin still reviews it.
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

    throw new PlaceInputError('Ask for "ideas" or a "draft".');
  } catch (error) {
    return errorResponse(error, "Unable to get suggestions");
  }
}
