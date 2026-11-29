import { randomUUID } from "node:crypto";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { PlaceAuthError, PlaceInputError, requireUploadCode, invalidatePlacesCache, type PlaceMeta } from "@/lib/places";
import { reconstructionSides, type Refinement } from "@/lib/refinements";
import { getBucket, getClient, getJsonWithEtag, headObject, putJson } from "@/lib/s3";

export const runtime = "nodejs";

function imageKeys(id: string, batch: Refinement) {
  return Array.from({ length: batch.count }, (_, index) => {
    return `places/${id}/raw/refinements/${batch.id}/${String(index).padStart(3, "0")}.jpg`;
  });
}

async function handle(request: Request, id: string, complete: boolean) {
  try {
    requireUploadCode(request.headers.get("x-upload-code"));
    if (!/^[a-f0-9]{8,32}$/.test(id)) return NextResponse.json({ error: "Model not found." }, { status: 404 });
    const body = await request.json();
    const rebuild = complete && body?.rebuild === true;
    const convertToPanorama = rebuild && body?.capture_mode === "inside";
    const side = body?.side;
    const count = body?.count;
    if (!rebuild && (!reconstructionSides.includes(side) || !Number.isInteger(count) || count < 1 || count > 5)) {
      throw new PlaceInputError("Choose a side and upload one to five photos.");
    }

    const key = `places/${id}/meta.json`;
    const record = await getJsonWithEtag<PlaceMeta>(key);
    if (!record) return NextResponse.json({ error: "Model not found." }, { status: 404 });
    const place = record.value;
    if (convertToPanorama && place.source_type !== "video") {
      throw new PlaceInputError("A 360-degree view requires an original video.");
    }
    if (place.capture_mode === "inside" && !rebuild) {
      throw new PlaceInputError("Inside views are rebuilt from the original video.");
    }
    const previous = place.refinements ?? [];
    if (complete && !rebuild && typeof body.batchId === "string" && [...previous, place.pending_refinement].some((batch) => batch?.id === body.batchId)) {
      return NextResponse.json({ queued: true });
    }
    if (place.status !== "ready" || !["video", "images"].includes(place.source_type ?? "")) {
      return NextResponse.json({ error: "Wait for this model to finish before adding another side." }, { status: 409 });
    }
    if (!rebuild && previous.reduce((total, batch) => total + batch.count, 0) + count > 30) {
      throw new PlaceInputError("This model can use up to 30 additional photos.");
    }

    if (!complete) {
      const batch = { id: randomUUID(), side, count };
      const upload = await Promise.all(imageKeys(id, batch).map((imageKey) => createPresignedPost(getClient(), {
        Bucket: getBucket(),
        Key: imageKey,
        Conditions: [["content-length-range", 1, env.MAX_UPLOAD_MB * 1_000_000]],
        Fields: { "Content-Type": "application/octet-stream" },
        Expires: 900,
      })));
      return NextResponse.json({ batchId: batch.id, upload }, { status: 201 });
    }

    let pending: NonNullable<PlaceMeta["pending_refinement"]>;
    if (rebuild) {
      pending = { id: randomUUID(), count: 0, restore_object_mode: convertToPanorama && place.capture_mode !== "inside" };
    } else {
      if (typeof body.batchId !== "string" || !/^[a-f0-9-]{36}$/.test(body.batchId)) {
        throw new PlaceInputError("Invalid photo batch.");
      }
      const batch: Refinement = { id: body.batchId, side, count };
      pending = batch;
      const objects = await Promise.all(imageKeys(id, batch).map(headObject));
      if (objects.some((object) => !object?.contentLength || object.contentLength > env.MAX_UPLOAD_MB * 1_000_000)) {
        throw new PlaceInputError("Some photos are missing or exceed the upload limit.");
      }
    }
    if (!record.etag) throw new Error("Model metadata has no ETag");
    await putJson(key, {
      ...place,
      capture_mode: convertToPanorama ? "inside" : place.capture_mode,
      status: convertToPanorama || place.capture_mode === "inside" ? "panorama_queued" : "uploaded",
      pending_refinement: pending,
      refinement_error: null,
      uploaded_at: new Date().toISOString(),
    }, record.etag);
    invalidatePlacesCache();
    return NextResponse.json({ queued: true });
  } catch (error) {
    if (error instanceof PlaceAuthError) return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof PlaceInputError || error instanceof SyntaxError) {
      return NextResponse.json({ error: error instanceof PlaceInputError ? error.message : "Invalid upload request." }, { status: 400 });
    }
    if (error instanceof Error && ["PreconditionFailed", "ConditionalRequestConflict"].includes(error.name)) {
      return NextResponse.json({ error: "The model changed during upload. Refresh and try again." }, { status: 409 });
    }
    console.error(error);
    return NextResponse.json({ error: "Could not save photos for this side." }, { status: 500 });
  }
}

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handle(request, (await params).id, false);
}

export async function PATCH(request: Request, { params }: Context) {
  return handle(request, (await params).id, true);
}
