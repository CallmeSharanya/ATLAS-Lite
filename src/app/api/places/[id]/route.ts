import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import {
  getPlace,
  invalidatePlacesCache,
  PlaceNotFoundError,
  publicPlace,
  requireAdminToken,
} from "@/lib/places";
import { deletePrefix, listAllKeys } from "@/lib/s3";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    return NextResponse.json(publicPlace(place));
  } catch (error) {
    if (error instanceof PlaceNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error(error);
    return NextResponse.json({ error: "Unable to read the place" }, { status: 500 });
  }
}

/**
 * DELETE /api/places/{id} (admin)
 *
 * Deletes every object under places/<id>/, then lists the prefix again and
 * fails loudly if anything remains.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const prefix = `places/${id}/`;
    const deleted = await deletePrefix(prefix);
    invalidatePlacesCache();
    const remaining = (await listAllKeys(prefix)).length;
    if (remaining > 0) {
      return NextResponse.json(
        { error: `Delete incomplete: ${remaining} object(s) remain under ${prefix}`, deleted, remaining },
        { status: 500 }
      );
    }
    if (deleted === 0) throw new PlaceNotFoundError();
    return NextResponse.json({ deleted, remaining: 0 });
  } catch (error) {
    return errorResponse(error, "Unable to delete the place");
  }
}
