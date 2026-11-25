/**
 * POST /api/places/{id}/access (public)
 *
 * Body {rungs: ["r0", "r2"]}: the quality levels one viewer load downloaded.
 * Stored as one small object per load under access/<id>/<date>/ for the
 * worker's per-level storage tiering. Nothing about the visitor is stored
 * (no IP, location or device), only which levels were used and when.
 */

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { getJson, putJson } from "@/lib/s3";
import { PlaceInputError, PlaceNotFoundError } from "@/lib/places";
import type { Manifest } from "@/lib/content";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    checkPlaceId(id);
    const body = await request.json();
    const manifest = await getJson<Manifest>(`places/${id}/pkg/manifest.json`);
    if (!manifest) throw new PlaceNotFoundError();
    const known = new Set(manifest.rungs.map((rung) => rung.id));
    const rungs: unknown = body.rungs;
    if (
      !Array.isArray(rungs) ||
      rungs.length === 0 ||
      rungs.length > known.size ||
      rungs.some((rung) => typeof rung !== "string" || !known.has(rung))
    ) {
      throw new PlaceInputError("rungs must list quality levels of this place");
    }
    const now = new Date();
    await putJson(`access/${id}/${now.toISOString().slice(0, 10)}/${randomUUID()}.json`, {
      at: now.toISOString(),
      rungs: [...new Set(rungs as string[])],
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "Unable to record the access");
  }
}
