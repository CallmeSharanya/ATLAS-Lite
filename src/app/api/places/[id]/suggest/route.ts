/**
 * POST /api/places/{id}/suggest (admin)
 *
 * Body {claims: string[]}. Asks Gemini (no web search) to label each claim
 * and match it to sources from the place's saved sources.json. Unknown source
 * ids are dropped, so the model cannot invent a citation. Only suggestions are
 * returned; the admin applies them and approves the narration as usual.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { buildSuggestPrompt, parseSuggestions } from "@/lib/citer";
import { contentKey } from "@/lib/content";
import { askGemini } from "@/lib/gemini";
import type { Source } from "@/lib/narration";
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
    const claims: unknown = body.claims;
    if (
      !Array.isArray(claims) ||
      claims.length === 0 ||
      claims.length > 30 ||
      claims.some((claim) => typeof claim !== "string" || !claim.trim() || claim.length > 2000)
    ) {
      throw new PlaceInputError("Write at least one claim (each up to 2000 characters) before asking for suggestions.");
    }
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    const sources = (await getJson<Source[]>(contentKey(id, "sources"))) ?? [];
    if (sources.length === 0) {
      throw new PlaceInputError("Save at least one source in the Sources tab first.");
    }

    const result = await askGemini(buildSuggestPrompt(place.name, claims as string[], sources));
    const suggestions = parseSuggestions(result.text, claims.length, sources);
    if (suggestions.length === 0) {
      throw new PlaceInputError("Gemini did not return usable suggestions. Try again.");
    }
    return NextResponse.json({ suggestions }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to suggest sources");
  }
}
