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
import { appendAudit } from "@/lib/audit";
import { purgePlace } from "@/lib/recovery";
import { bucketProtection } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    return NextResponse.json({
      ...publicPlace(place),
      source_type: place.source_type,
      capture_mode: place.capture_mode,
      ready_at: place.ready_at,
      listed_at: place.listed_at,
      refinements: place.refinements?.map(({ side, count }) => ({ side, count })),
      rebuilding: place.pending_refinement?.count === 0,
      pending_side: place.pending_refinement?.side,
      refinement_error: place.refinement_error,
      failure_hint: place.status === "failed" ? place.failure_hint : undefined,
    });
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
 * fails loudly if anything remains. With bucket versioning on, earlier
 * versions stay recoverable (see POST /api/places/{id}/restore).
 *
 * DELETE /api/places/{id}?permanent=1 removes every version and delete
 * marker too, so nothing can be restored (for privacy requests).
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

    if (new URL(request.url).searchParams.get("permanent") === "1") {
      const { removed, remaining } = await purgePlace(id);
      if (remaining > 0) {
        return NextResponse.json(
          { error: `Permanent delete incomplete: ${remaining} version(s) remain under ${prefix}`, removed, remaining },
          { status: 500 }
        );
      }
      if (removed === 0) throw new PlaceNotFoundError();
      await appendAudit({ actor: "admin", action: "place.purged", place_id: id, details: { versions_removed: removed } });
      return NextResponse.json({ deleted: removed, remaining: 0, recoverable: false });
    }

    const recoverable = (await bucketProtection()).versioning === "Enabled";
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
    await appendAudit({ actor: "admin", action: "place.deleted", place_id: id, details: { objects: deleted, recoverable } });
    return NextResponse.json({ deleted, remaining: 0, recoverable });
  } catch (error) {
    return errorResponse(error, "Unable to delete the place");
  }
}
