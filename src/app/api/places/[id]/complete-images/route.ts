import { NextResponse } from "next/server";
import { getPlace, PlaceAuthError, PlaceInputError, PlaceNotFoundError, PlaceStateError, requireUploadCode, savePlace, videoUploadKey } from "@/lib/places";
import { headObject } from "@/lib/s3";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireUploadCode(request.headers.get("x-upload-code"));
    const { id } = await params;
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    const video = place.source_type === "video";
    if ((video || place.source_type === "images") && ["uploaded", "processing", "panorama_queued", "panorama_processing", "ready"].includes(place.status)) {
      return NextResponse.json({ id });
    }
    if (place.status !== "awaiting_images") throw new PlaceStateError("This reconstruction is no longer waiting for files");
    if (video) {
      const object = await headObject(videoUploadKey(id));
      if (!object?.contentLength) throw new PlaceInputError("The video upload is missing.");
    } else {
      const count = place.image_count ?? 0;
      if (!Number.isInteger(count) || count < 3 || count > 20) throw new PlaceInputError("Invalid reconstruction image count");
      for (let index = 0; index < count; index += 1) {
        const image = await headObject(`places/${id}/raw/images/${String(index).padStart(3, "0")}.jpg`);
        if (!image?.contentLength) throw new PlaceInputError(`Image ${index + 1} is missing`);
      }
    }
    await savePlace({ ...place, status: place.capture_mode === "inside" ? "panorama_queued" : "uploaded", uploaded_at: new Date().toISOString() });
    return NextResponse.json({ id });
  } catch (error) {
    if (error instanceof PlaceAuthError) return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof PlaceNotFoundError) return NextResponse.json({ error: error.message }, { status: 404 });
    if (error instanceof PlaceInputError || error instanceof PlaceStateError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error(error);
    return NextResponse.json({ error: "Unable to complete the upload" }, { status: 500 });
  }
}
