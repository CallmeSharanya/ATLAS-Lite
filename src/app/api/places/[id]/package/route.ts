/**
 * GET /api/places/{id}/package
 *
 * Only for ready places (else 409). Returns {meta, manifest, hotspots,
 * narrations, sources}; every rung and audio file has a 1-hour signed URL and
 * only approved narration is included.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { getPlacePackage } from "@/lib/content";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    checkPlaceId(id);
    return NextResponse.json(await getPlacePackage(id), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error, "Unable to load the 3D package");
  }
}
