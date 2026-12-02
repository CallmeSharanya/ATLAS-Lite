/**
 * PATCH /api/places/{id}/stories/{storyId} (admin)
 *
 * Body {decision: "approved" | "rejected", reviewer, note?}. Approved stories
 * show the contributor's label and the reviewer's name; rejected stories are
 * hidden from visitors but kept, so the decision can be changed later.
 */

import { NextResponse } from "next/server";
import { appendAudit } from "@/lib/audit";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { getStory, saveStory } from "@/lib/storyStore";
import { reviewStory } from "@/lib/stories";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; storyId: string }> }
) {
  try {
    requireAdminToken(request.headers.get("x-admin-token"));
    const { id, storyId } = await params;
    checkPlaceId(id);
    const story = await getStory(id, storyId);
    if (!story) throw new PlaceNotFoundError();
    const body = await request.json();
    let reviewed;
    try {
      reviewed = reviewStory(story, body?.decision, body?.reviewer, body?.note, new Date().toISOString());
    } catch (problem) {
      throw new PlaceInputError((problem as Error).message);
    }
    await saveStory(id, reviewed);
    await appendAudit({
      actor: "admin",
      action: reviewed.status === "approved" ? "story.approved" : "story.rejected",
      place_id: id,
      details: { story: story.id, reviewer: reviewed.reviewer ?? "", label: story.label },
    });
    return NextResponse.json(reviewed);
  } catch (error) {
    return errorResponse(error, "Unable to save the review");
  }
}
