/**
 * POST /api/admin/link-preview (admin)
 *
 * Body {url}. Fetches the public page and returns {url, title, site, type}
 * so "Add from link" can fill in a source. Nothing is stored.
 */

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api";
import { previewLink } from "@/lib/linkPreview";
import { PlaceInputError, requireAdminToken } from "@/lib/places";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const body = await request.json();
    if (typeof body.url !== "string" || !body.url.trim() || body.url.length > 2000) {
      throw new PlaceInputError("Paste a web address (http or https).");
    }
    return NextResponse.json(await previewLink(body.url));
  } catch (error) {
    return errorResponse(error, "Unable to read that page");
  }
}
