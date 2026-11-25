/**
 * GET /api/admin/storage (admin)
 *
 * The storage dashboard report: per-place, per-level storage classes and
 * access counts, protection settings, cost estimate and audit-chain check.
 */

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { requireAdminToken } from "@/lib/places";
import { buildStorageReport } from "@/lib/storageReport";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    return NextResponse.json(await buildStorageReport(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to build the storage report");
  }
}
