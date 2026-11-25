/**
 * PATCH /api/places/{id}/meta (admin)
 *
 * Updates `name` and `orientation_euler_deg` only.
 */

import { NextResponse } from "next/server";
import { appendAudit } from "@/lib/audit";
import { checkPlaceId, errorResponse } from "@/lib/api";
import {
  getPlace,
  PlaceInputError,
  PlaceNotFoundError,
  requireAdminToken,
  savePlace,
} from "@/lib/places";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const body = await request.json();
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();

    const updated = { ...place };
    if (body.name !== undefined) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name || name.length > 200) throw new PlaceInputError("Name must be 1 to 200 characters");
      updated.name = name;
    }
    if (body.orientation_euler_deg !== undefined) {
      const angles = body.orientation_euler_deg;
      if (
        !Array.isArray(angles) ||
        angles.length !== 3 ||
        angles.some((value: unknown) => typeof value !== "number" || !Number.isFinite(value))
      ) {
        throw new PlaceInputError("orientation_euler_deg must be three numbers");
      }
      updated.orientation_euler_deg = angles as [number, number, number];
    }
    await savePlace(updated);
    await appendAudit({
      actor: "admin",
      action: "place.meta_updated",
      place_id: id,
      details: { name: updated.name, orientation: (updated.orientation_euler_deg ?? [0, 0, 0]).map(String) },
    });
    return NextResponse.json(updated);
  } catch (error) {
    return errorResponse(error, "Unable to update the place");
  }
}
