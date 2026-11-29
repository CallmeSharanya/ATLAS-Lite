/**
 * GET /api/places/{id}/admin (admin)
 *
 * Everything the editor needs: the full meta record and, for ready places,
 * the package including draft narration. (Not in SPEC section 5; the admin
 * editor needs drafts, which the public package hides.)
 */

import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { getPlacePackage } from "@/lib/content";
import { geminiEnabled } from "@/lib/gemini";
import { getPlace, PlaceNotFoundError, requireAdminToken } from "@/lib/places";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id } = await params;
    checkPlaceId(id);
    const meta = await getPlace(id);
    if (!meta) throw new PlaceNotFoundError();
    const isReconstruction = meta.source_type === "images" || meta.source_type === "video";
    const pkg = meta.status === "ready" && !isReconstruction ? await getPlacePackage(id, false) : null;
    return NextResponse.json({ meta, package: pkg, llm: geminiEnabled() }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Unable to load the place for editing");
  }
}
