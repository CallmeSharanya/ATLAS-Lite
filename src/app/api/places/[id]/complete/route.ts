import { NextResponse } from "next/server";
import {
  completePlaceUpload,
  PlaceAuthError,
  PlaceInputError,
  PlaceNotFoundError,
  PlaceStateError,
  publicPlace,
  requireUploadCode,
} from "@/lib/places";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireUploadCode(request.headers.get("x-upload-code"));
    const { id } = await params;
    const place = await completePlaceUpload(id);
    return NextResponse.json(publicPlace(place));
  } catch (error) {
    if (error instanceof PlaceAuthError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof PlaceNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof PlaceInputError || error instanceof PlaceStateError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error(error);
    return NextResponse.json({ error: "Unable to complete the upload" }, { status: 500 });
  }
}
