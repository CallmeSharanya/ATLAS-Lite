/**
 * GET /api/admin/places (admin)
 *
 * Every place with its status, including awaiting_upload and failed ones,
 * for the admin table. Also used to check the admin token at login.
 */

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { listPlaces, requireAdminToken } from "@/lib/places";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const places = await listPlaces({ includeUnlisted: true });
    return NextResponse.json(
      places
        .map(({ id, name, status, created_at, error }) => ({
          id,
          name,
          status,
          created_at,
          error: error ?? null,
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      { headers: { "cache-control": "no-store" } }
    );
  } catch (error) {
    return errorResponse(error, "Unable to list places");
  }
}
