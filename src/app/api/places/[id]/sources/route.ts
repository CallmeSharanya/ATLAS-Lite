/**
 * PUT /api/places/{id}/sources (admin)
 *
 * Replaces the source register for the place.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { contentKey } from "@/lib/content";
import { parseSources } from "@/lib/narration";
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
    let sources;
    try {
      sources = parseSources(body);
    } catch (problem) {
      throw new PlaceInputError((problem as Error).message);
    }
    if (!(await getPlace(id))) throw new PlaceNotFoundError();
    await putJson(contentKey(id, "sources"), sources);
    return NextResponse.json(sources);
  } catch (error) {
    return errorResponse(error, "Unable to save the sources");
  }
}
