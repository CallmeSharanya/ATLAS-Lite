/**
 * PUT /api/places/{id}/narration/{hid}.{lang} (admin)
 *
 * Saves a narration. Drafts are saved even with problems (returned as
 * `errors`); approving with problems returns 422 with the list of messages.
 * Approving deletes any existing mp3 so the worker regenerates the audio.
 */

import { NextResponse } from "next/server";
import { appendAudit, fingerprint } from "@/lib/audit";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { audioKey, contentKey, narrationKey } from "@/lib/content";
import {
  ID_RE,
  LANGUAGE_RE,
  parseNarration,
  validateNarration,
  type Source,
} from "@/lib/narration";
import { getPlace, PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { deleteObject, getJson, putJson } from "@/lib/s3";

export const runtime = "nodejs";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; file: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id, file } = await params;
    checkPlaceId(id);
    const match = /^(.+)\.([^.]+)$/.exec(decodeURIComponent(file));
    if (!match || !ID_RE.test(match[1]) || !LANGUAGE_RE.test(match[2])) {
      throw new PlaceInputError('The narration name must look like "h1.en"');
    }
    const [, hotspotId, language] = match;
    if (!(await getPlace(id))) throw new PlaceNotFoundError();

    let narration;
    try {
      narration = parseNarration(await request.json(), hotspotId, language);
    } catch (problem) {
      if (problem instanceof SyntaxError) throw problem;
      throw new PlaceInputError((problem as Error).message);
    }

    const sources = (await getJson<Source[]>(contentKey(id, "sources"))) ?? [];
    const errors = validateNarration(narration, sources);
    if (narration.status === "approved" && errors.length) {
      return NextResponse.json(
        { error: "This narration cannot be approved yet", errors },
        { status: 422 }
      );
    }

    const saved = { ...narration, updated_at: new Date().toISOString() };
    await putJson(narrationKey(id, hotspotId, language), saved);
    if (saved.status === "approved") await deleteObject(audioKey(id, hotspotId, language));
    await appendAudit({
      actor: "admin",
      action: saved.status === "approved" ? "narration.approved" : "narration.draft_saved",
      place_id: id,
      details: {
        hotspot: hotspotId,
        language,
        reviewer: saved.reviewer,
        claims: saved.claims.length,
        labels: saved.claims.map((claim) => claim.label),
        fingerprint: fingerprint(saved.claims),
      },
    });
    return NextResponse.json({ narration: saved, errors });
  } catch (error) {
    return errorResponse(error, "Unable to save the narration");
  }
}
