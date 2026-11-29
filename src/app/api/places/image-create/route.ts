import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import {
  createImageUploads,
  createVideoUpload,
  generatePlaceId,
  PlaceAuthError,
  PlaceInputError,
  requireUploadCode,
  savePlace,
} from "@/lib/places";

import { env } from "@/lib/env";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    requireUploadCode(request.headers.get("x-upload-code"));
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new PlaceInputError("Provide a reconstruction request.");
    }
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const objectReconstruction = body.lat === undefined && body.lng === undefined;
    const lat = objectReconstruction ? 0 : Number(body.lat);
    const lng = objectReconstruction ? 0 : Number(body.lng);
    const video = body.source_type === "video";
    const inside = body.capture_mode === "inside";
    if (inside && !video) throw new PlaceInputError("Inside view requires a fixed-position 360° video.");
    const imageCount = Number(body.image_count);
    if (
      !name || name.length > 200 || !Number.isFinite(lat) ||
      !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 ||
      lng > 180 || body.consent !== true
    ) {
      throw new PlaceInputError("Provide a name and permission to process the upload");
    }
    if (video && (!Number.isSafeInteger(body.video_bytes) || body.video_bytes < 1 || body.video_bytes > env.MAX_UPLOAD_MB * 1_000_000)) {
      throw new PlaceInputError(`Choose a video up to ${env.MAX_UPLOAD_MB} MB.`);
    }
    if (!video && (!Number.isInteger(imageCount) || imageCount < 3 || imageCount > 20)) {
      throw new PlaceInputError("Choose 3 to 20 photos.");
    }
    const id = objectReconstruction ? randomBytes(16).toString("hex") : generatePlaceId();
    const upload = video ? [await createVideoUpload(id)] : await createImageUploads(id, imageCount);
    await savePlace({
      id, name, lat, lng, status: "awaiting_images",
      source_type: video ? "video" : "images",
      capture_mode: inside ? "inside" : undefined,
      image_count: video ? undefined : imageCount,
      object_reconstruction: objectReconstruction,
      created_at: new Date().toISOString(),
      orientation_euler_deg: [0, 0, 0], error: null,
    });
    return NextResponse.json({ id, upload }, { status: 201 });
  } catch (error) {
    if (error instanceof PlaceAuthError) return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
    if (error instanceof PlaceInputError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error(error);
    return NextResponse.json({ error: "Unable to create the reconstruction" }, { status: 500 });
  }
}
