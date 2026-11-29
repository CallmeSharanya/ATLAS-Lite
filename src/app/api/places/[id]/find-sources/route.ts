/**
 * POST /api/places/{id}/find-sources (admin)
 *
 * Body {claim}. Asks Gemini, grounded with Google Search, where the claim can
 * be checked. Returns {text, citations, searchSuggestionsHtml} for the admin
 * who asked. Grounded results must not be stored (Gemini API terms), so this
 * route writes nothing; the admin opens the pages and adds real sources by hand.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { askGemini } from "@/lib/gemini";
import { getPlace, PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";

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
    const claim = typeof body.claim === "string" ? body.claim.trim() : "";
    if (!claim || claim.length > 1000) throw new PlaceInputError("Write the claim first (up to 1000 characters).");
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();

    const prompt = [
      `Heritage site: "${place.name}".`,
      `Claim: "${claim}"`,
      "Search the web for reliable sources that confirm or contradict this claim.",
      "Prefer the Archaeological Survey of India, state archaeology departments, gazetteers,",
      "inscription volumes, academic papers and museum or university pages over blogs.",
      "In 2 to 4 short sentences, say whether the claim is supported, contradicted or unclear,",
      "and what the best sources say. Do not make up facts that are not in the sources.",
    ].join("\n");

    const result = await askGemini(prompt, { search: true });
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to search for sources");
  }
}
