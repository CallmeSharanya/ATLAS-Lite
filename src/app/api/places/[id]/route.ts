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
    return NextResponse.json({
      ...publicPlace(place),
      source_type: place.source_type,
      capture_mode: place.capture_mode,
      ready_at: place.ready_at,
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
