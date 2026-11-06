import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import {
  haversineDistanceM,
  isStorageConfigurationError,
  listPlaces,
  publicPlace,
} from "@/lib/places";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const lat = Number(url.searchParams.get("lat"));
    const lng = Number(url.searchParams.get("lng"));
    const radius = Number(
      url.searchParams.get("radius") ?? env.NEARBY_RADIUS_M
    );
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      !Number.isFinite(radius) ||
      radius <= 0
    ) {
      return NextResponse.json(
        { error: "Provide valid lat, lng, and a positive radius" },
        { status: 400 }
      );
    }

    const matches = (await listPlaces())
      .filter(
        (place) =>
          place.status !== "awaiting_upload" && place.status !== "failed"
      )
      .map((place) => ({
        ...publicPlace(place),
        distance_m: haversineDistanceM(place.lat, place.lng, lat, lng),
      }))
      .filter((place) => place.distance_m <= radius)
      .sort((a, b) => a.distance_m - b.distance_m);

    return NextResponse.json(matches);
  } catch (error) {
    console.error(error);
    if (isStorageConfigurationError(error)) {
      return NextResponse.json(
        { error: "Storage is unavailable. Check AWS credentials, region, and bucket settings." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Unable to search nearby places" }, { status: 500 });
  }
}
