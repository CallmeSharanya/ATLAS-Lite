import { NextResponse } from "next/server";
import { getPlace, PlaceNotFoundError, publicPlace } from "@/lib/places";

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
