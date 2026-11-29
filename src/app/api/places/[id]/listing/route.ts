import { checkPlaceId, errorResponse } from "@/lib/api";
import { invalidatePlacesCache, PlaceInputError, PlaceNotFoundError, PlaceStateError, requireUploadCode, type PlaceMeta } from "@/lib/places";
import { getJson, getJsonWithEtag, putJson } from "@/lib/s3";

export const runtime = "nodejs";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireUploadCode(request.headers.get("x-upload-code"));
    const { id } = await params;
    checkPlaceId(id);
    const body = await request.json();
    if (typeof body?.listed !== "boolean") throw new PlaceInputError("Choose whether to list this result.");
    const key = `places/${id}/meta.json`;
    const record = await getJsonWithEtag<PlaceMeta>(key);
    if (!record) throw new PlaceNotFoundError();
    const place = record.value;
    if (place.source_type !== "images" && place.source_type !== "video") {
      throw new PlaceStateError("This action is for generated models and panoramas.");
    }
    if (body.listed) {
      if (place.status !== "ready") throw new PlaceStateError("Wait for the result to finish processing.");
      const manifest = await getJson<{ kind?: string }>(`places/${id}/pkg/${place.manifest_file ?? "manifest.json"}`);
      if (place.capture_mode === "inside" ? manifest?.kind !== "panorama" : !["mesh", "pointcloud"].includes(manifest?.kind ?? "")) {
        throw new PlaceStateError("The generated result is not ready to share.");
      }
    }

    const listedAt = body.listed ? place.listed_at ?? new Date().toISOString() : null;
    if (listedAt !== place.listed_at) {
      if (!record.etag) throw new PlaceStateError("Could not confirm the current listing. Try again.");
      await putJson(key, { ...place, listed_at: listedAt }, record.etag);
      invalidatePlacesCache();
    }
    return Response.json({ listed_at: listedAt ?? null });
  } catch (error) {
    if (error instanceof Error && ["PreconditionFailed", "ConditionalRequestConflict"].includes(error.name)) {
      return Response.json({ error: "The result changed. Refresh and try again." }, { status: 409 });
    }
    return errorResponse(error, "Could not update the listing.");
  }
}
