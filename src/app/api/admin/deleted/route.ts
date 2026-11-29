/**
 * GET /api/admin/deleted (admin)
 *
 * Deleted places that can still be restored from S3 versions.
 */

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { requireAdminToken } from "@/lib/places";
import { listDeletedPlaces } from "@/lib/recovery";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    return NextResponse.json(await listDeletedPlaces(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to list deleted places");
  }
}
