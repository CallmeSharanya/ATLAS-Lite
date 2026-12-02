/**
 * PATCH /api/places/{id}/stories/{storyId} (admin)
 *
 * Body {edit?: {title, text, label, source}, decision?: "approved" | "rejected",
 * reviewer, note?}. An edit corrects a request (and can be sent with a decision,
 * e.g. "edit and approve"). Approved stories
 * show the contributor's label and the reviewer's name; rejected stories are
 * hidden from visitors but kept, so the decision can be changed later.
 */

import { NextResponse } from "next/server";
import { appendAudit } from "@/lib/audit";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { getStory, saveStory, withNarration } from "@/lib/storyStore";
import { editStory, reviewStory, type Story } from "@/lib/stories";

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
    const now = new Date().toISOString();
    const edit = body?.edit && typeof body.edit === "object" ? body.edit : null;
    if (!edit && body?.decision === undefined) throw new PlaceInputError("Send an edit or a decision.");
    let reviewed: Story = story;
    try {
      if (edit) reviewed = editStory(reviewed, edit, now);
      if (body?.decision !== undefined) reviewed = reviewStory(reviewed, body.decision, body.reviewer, body.note, now);
    } catch (problem) {
      throw new PlaceInputError((problem as Error).message);
    }
    await saveStory(id, reviewed);
    if (edit) {
      await appendAudit({
        actor: "admin",
        action: "story.edited",
        place_id: id,
        details: { story: story.id, before: { title: story.title, label: story.label, source: story.source ?? "" } },
      });
    }
    if (body?.decision !== undefined) {
      await appendAudit({
        actor: "admin",
        action: reviewed.status === "approved" ? "story.approved" : "story.rejected",
        place_id: id,
        details: { story: story.id, reviewer: reviewed.reviewer ?? "", label: reviewed.label },
      });
    }
    return NextResponse.json(await withNarration(id, reviewed));
  } catch (error) {
    return errorResponse(error, "Unable to save the review");
  }
}
