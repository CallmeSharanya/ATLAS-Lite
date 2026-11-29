/**
 * POST /api/places/{id}/suggest-hotspots (admin)
 *
 * Asks Gemini for features worth a hotspot at this place. Returns
 * {ideas: [{label, look_for}]}; nothing is saved. The admin orbits to each
 * feature and places it, because a text model cannot see the 3D scan.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { buildHotspotPrompt, parseHotspotIdeas } from "@/lib/citer";
import { contentKey } from "@/lib/content";
import { askGemini } from "@/lib/gemini";
import type { Hotspot } from "@/lib/narration";
import { getPlace, PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { getJson } from "@/lib/s3";

export const runtime = "nodejs";

const MAX_IDEAS = 8;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    const existing = ((await getJson<Hotspot[]>(contentKey(id, "hotspots"))) ?? []).map((h) => h.label);

    const result = await askGemini(buildHotspotPrompt(place.name, existing, MAX_IDEAS));
    const ideas = parseHotspotIdeas(result.text, existing, MAX_IDEAS);
    if (ideas.length === 0) throw new PlaceInputError("Gemini did not return usable hotspot ideas. Try again.");
    return NextResponse.json({ ideas }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to suggest hotspots");
  }
}
