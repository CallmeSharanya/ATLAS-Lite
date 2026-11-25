/**
 * POST /api/places/{id}/draft-narration (admin)
 *
 * Body {hotspot_id, language}. Gemini (no web search) drafts 2 to 5 claims
 * and proposes source links from what it knows. Every proposed link is then
 * opened on the server and kept only if the page exists and mentions the
 * topic; a documented claim left with no working link becomes unverified.
 *
 * Returns {claims: [{text, label, proposed: [{url, title, site, type}]}],
 * dropped}. Nothing is saved: the admin reviews the draft, adds the sources
 * they accept and approves the narration as usual.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { buildDraftPrompt, keywords, parseDraft } from "@/lib/citer";
import { contentKey } from "@/lib/content";
import { askGemini } from "@/lib/gemini";
import { verifyProposedSource } from "@/lib/linkPreview";
import { LANGUAGE_RE, type Hotspot } from "@/lib/narration";
import { getPlace, PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { getJson } from "@/lib/s3";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const body = await request.json();
    const language = typeof body.language === "string" && LANGUAGE_RE.test(body.language) ? body.language : "en";
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    const hotspots = (await getJson<Hotspot[]>(contentKey(id, "hotspots"))) ?? [];
    const hotspot = hotspots.find((item) => item.id === body.hotspot_id);
    if (!hotspot) throw new PlaceInputError("Save the hotspot first, then draft its narration.");

    const result = await askGemini(buildDraftPrompt(place.name, hotspot.label, language));
    const draft = parseDraft(result.text);
    if (draft.length === 0) throw new PlaceInputError("Gemini did not return a usable draft. Try again.");

    // Open every proposed link in parallel; keep the ones that exist and fit the topic.
    let dropped = 0;
    const claims = await Promise.all(
      draft.map(async (claim) => {
        const words = keywords(place.name, hotspot.label);
        const checked = await Promise.all(claim.proposed.map((source) => verifyProposedSource(source.url, words)));
        const proposed = checked.filter((source) => source !== null);
        dropped += claim.proposed.length - proposed.length;
        return {
          text: claim.text,
          label: claim.label === "documented" && proposed.length ? "documented" : "unverified",
          proposed,
        };
      })
    );
    return NextResponse.json({ claims, dropped }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to draft the narration");
  }
}
