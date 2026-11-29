/**
 * PUT /api/places/{id}/hotspots (admin)
 *
 * Replaces the hotspot list after checking ids, labels and 3-number positions.
 */

import { NextResponse } from "next/server";
import { appendAudit, fingerprint } from "@/lib/audit";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { contentKey } from "@/lib/content";
import { parseHotspots } from "@/lib/narration";
import { getPlace, PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { putJson } from "@/lib/s3";

export const runtime = "nodejs";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const body = await request.json();
    let hotspots;
    try {
      hotspots = parseHotspots(body);
    } catch (problem) {
      throw new PlaceInputError((problem as Error).message);
    }
    if (!(await getPlace(id))) throw new PlaceNotFoundError();
    await putJson(contentKey(id, "hotspots"), hotspots);
    await appendAudit({
      actor: "admin",
      action: "hotspots.saved",
      place_id: id,
      details: { count: hotspots.length, fingerprint: fingerprint(hotspots) },
    });
    return NextResponse.json(hotspots);
  } catch (error) {
    return errorResponse(error, "Unable to save the hotspots");
  }
}
