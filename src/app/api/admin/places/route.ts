/**
 * GET /api/admin/places (admin)
 *
 * Every place with its status, including awaiting_upload and failed ones,
 * for the admin table. Also used to check the admin token at login.
 */

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { listPlaces, requireAdminToken } from "@/lib/places";
import { getJson, listAllKeys } from "@/lib/s3";
import { storyPrefix } from "@/lib/storyStore";
import { storyStatus, type Story } from "@/lib/stories";

/** Stories still waiting for an admin decision. */
async function pendingStories(id: string): Promise<number> {
  const keys = (await listAllKeys(storyPrefix(id))).filter((key) => key.endsWith(".json"));
  const stories = await Promise.all(keys.map((key) => getJson<Story>(key)));
  return stories.filter((story) => story && storyStatus(story) === "pending").length;
}

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const places = await listPlaces({ includeUnlisted: true });
    const pending = await Promise.all(
      places.map((place) => (place.status === "ready" ? pendingStories(place.id).catch(() => 0) : 0))
    );
    return NextResponse.json(
      places
        .map(({ id, name, status, created_at, error, source_type }, index) => ({
          id,
          name,
          status,
          created_at,
          error: error ?? null,
          source_type: source_type ?? "ply",
          pending_stories: pending[index],
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      { headers: { "cache-control": "no-store" } }
    );
  } catch (error) {
    return errorResponse(error, "Unable to list places");
  }
}
