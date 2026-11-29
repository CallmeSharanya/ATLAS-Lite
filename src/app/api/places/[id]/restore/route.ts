/**
 * POST /api/places/{id}/restore (admin)
 *
 * Brings back a deleted place from its S3 versions by removing the delete
 * markers (needs bucket versioning). Returns {restored, status}.
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { appendAudit } from "@/lib/audit";
import { getPlace, PlaceInputError, requireAdminToken } from "@/lib/places";
import { restorePlace } from "@/lib/recovery";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const restored = await restorePlace(id);
    const place = await getPlace(id);
    if (restored === 0 || !place) {
      throw new PlaceInputError("Nothing to restore. The place is not deleted, or it was deleted permanently.");
    }
    await appendAudit({ actor: "admin", action: "place.restored", place_id: id, details: { objects: restored } });
    return NextResponse.json({ restored, status: place.status, name: place.name });
  } catch (error) {
    return errorResponse(error, "Unable to restore the place");
  }
}
