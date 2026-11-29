import { NextResponse } from "next/server";
import { appendAudit } from "@/lib/audit";
import {
  createUpload,
  findDuplicate,
  generatePlaceId,
  isSha256Hex,
  listPlaces,
  PlaceAuthError,
  PlaceInputError,
  publicPlace,
  requireUploadCode,
  savePlace,
  isStorageConfigurationError,
} from "@/lib/places";

export const runtime = "nodejs";

function errorResponse(error: unknown) {
  if (error instanceof PlaceAuthError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof PlaceInputError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  console.error(error);
  if (isStorageConfigurationError(error)) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Storage configuration is missing." },
      { status: 503 }
    );
  }
  return NextResponse.json({ error: "Unable to process the places request" }, { status: 500 });
}

export async function GET() {
  try {
    const places = await listPlaces();
    return NextResponse.json(
      places
        .filter((place) => !["awaiting_upload", "awaiting_images"].includes(place.status))
        .map(publicPlace)
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireUploadCode(request.headers.get("x-upload-code"));
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const lat = typeof body.lat === "number" ? body.lat : Number(body.lat);
    const lng = typeof body.lng === "number" ? body.lng : Number(body.lng);
    const accuracy =
      body.accuracy_m === undefined ? undefined : Number(body.accuracy_m);

    if (
      !name ||
      name.length > 200 ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0)) ||
      body.consent !== true ||
      (body.sha256 !== undefined && !isSha256Hex(body.sha256))
    ) {
      throw new PlaceInputError(
        "Provide a name, valid coordinates, consent, an optional valid accuracy and an optional sha256"
      );
    }

    const duplicate = await findDuplicate(lat, lng);
    if (duplicate) {
      return NextResponse.json(
        { existing: publicPlace(duplicate) },
        { status: 409 }
      );
    }

    const id = generatePlaceId();
    const upload = await createUpload(id, body.sha256);
    await savePlace({
      id,
      name,
      lat,
      lng,
      ...(accuracy === undefined ? {} : { accuracy_m: accuracy }),
      status: "awaiting_upload",
      created_at: new Date().toISOString(),
      orientation_euler_deg: [0, 0, 0],
      error: null,
      ...(isSha256Hex(body.sha256) ? { upload_sha256: body.sha256 } : {}),
    });
    await appendAudit({
      actor: "uploader",
      action: "place.created",
      place_id: id,
      details: { name, has_checksum: isSha256Hex(body.sha256) },
    });
    return NextResponse.json({ id, upload }, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
