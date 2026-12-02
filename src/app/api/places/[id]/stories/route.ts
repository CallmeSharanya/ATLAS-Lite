/**
 * GET  /api/places/{id}/stories          stories visitors may see (pending + approved)
 * GET  /api/places/{id}/stories?review=1 every story, rejected too (admin)
 * GET  /api/places/{id}/stories?audio=<story-id>  the story's recording
 * POST /api/places/{id}/stories          add a story (anyone); saved as pending
 *
 * Pending stories are shown to visitors labelled Unverified until an admin
 * approves or rejects them (PATCH /api/places/{id}/stories/{storyId}).
 */

import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { appendAudit } from "@/lib/audit";
import { errorResponse } from "@/lib/api";
import { PlaceInputError, PlaceNotFoundError, requireAdminToken } from "@/lib/places";
import { getBucket, getClient } from "@/lib/s3";
import { getStory, narrationKey, readStories, saveStory, STORY_ID_RE, storyPrefix as prefix, storyViewFor as storyView } from "@/lib/storyStore";
import { storyStatus, visibleStories, type Story, type StoryPoint } from "@/lib/stories";

export const runtime = "nodejs";
const maxAudio = 2 * 1024 * 1024;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const view = await storyView(id);
    const search = new URL(request.url).searchParams;
    // ?audio=<id>: the contributor's own recording. ?narration=<id>: the spoken narration the worker made.
    const audioId = search.get("audio");
    const narrationId = search.get("narration");
    if (audioId !== null || narrationId !== null) {
      const storyId = audioId ?? narrationId ?? "";
      if (!STORY_ID_RE.test(storyId)) throw new PlaceNotFoundError();
      const story = await getStory(id, storyId);
      if (!story || story.view !== view || storyStatus(story) === "rejected") throw new PlaceNotFoundError();
      let key: string | null;
      let type: string;
      if (audioId !== null) {
        if (!story.audioType) throw new PlaceNotFoundError();
        key = prefix(id) + storyId + ".audio";
        type = story.audioType;
      } else {
        key = await narrationKey(id, story);
        type = "audio/mpeg";
      }
      if (!key) throw new PlaceNotFoundError();
      const range = request.headers.get("range");
      const asset = await getClient().send(new GetObjectCommand({
        Bucket: getBucket(), Key: key,
        Range: range && /^bytes=\d*-\d*$/.test(range) ? range : undefined,
      }));
      if (!asset.Body) throw new PlaceNotFoundError();
      const headers = new Headers({ "Content-Type": type, "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" });
      if (asset.ContentRange) headers.set("Content-Range", asset.ContentRange);
      if (asset.ContentLength !== undefined) headers.set("Content-Length", String(asset.ContentLength));
      return new Response(asset.Body.transformToWebStream(), { status: asset.ContentRange ? 206 : 200, headers });
    }
    const all = await readStories(id, view);
    let stories = visibleStories(all);
    if (search.get("review") === "1") {
      requireAdminToken(request.headers.get("x-admin-token"));
      stories = all;
    }
    return Response.json(stories, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Could not load stories.");
  }
}

async function contribution(request: Request) {
  const reader = request.body?.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  if (!reader) throw new PlaceInputError("Add a story first.");
  try {
    while (true) {
      const entry = await reader.read();
      if (entry.done) break;
      size += entry.value.byteLength;
      if (size > maxAudio + 32_768) throw new PlaceInputError("Keep the recording under 2 MB.");
      chunks.push(Buffer.from(entry.value));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return new Response(Buffer.concat(chunks), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData().catch(() => {
    throw new PlaceInputError("Could not read the submitted story.");
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    // The admin adds hotspots directly: same form, approved at once. A wrong token is refused.
    const adminToken = request.headers.get("x-admin-token");
    if (adminToken) requireAdminToken(adminToken);
    const byAdmin = Boolean(adminToken);
    const view = await storyView(id);
    const form = await contribution(request);
    const title = String(form.get("title") ?? "").trim();
    const text = String(form.get("text") ?? "").trim();
    const label = form.get("label");
    const position: unknown = JSON.parse(String(form.get("position") ?? "null"));
    const source = String(form.get("source") ?? "").trim();
    if (form.get("view") !== view || !Array.isArray(position) || position.length !== 3 ||
        !position.every((value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e7) ||
        (view === "panorama" && Math.abs(Math.hypot(...position) - 1) > 0.01)) throw new PlaceInputError("Choose a spot in the current viewer.");
    if (!title || title.length > 100 || text.length > 3000) throw new PlaceInputError("Give the story a short title and use up to 3,000 characters.");
    if (label !== "documented" && label !== "oral_tradition" && label !== "unverified") throw new PlaceInputError("Choose a claim label.");
    if (label === "documented" && !source) throw new PlaceInputError("Add a source link for a documented claim.");
    if (source) {
      let link: URL | undefined;
      try { link = new URL(source); } catch { /* validation below */ }
      if (!link || !["https:", "http:"].includes(link.protocol) || source.length > 2048) throw new PlaceInputError("The source must be a web link (https://…).");
    }

    const audio = form.get("audio");
    let bytes: Buffer | undefined;
    let audioType: string | undefined;
    if (audio instanceof Blob && audio.size) {
      if (audio.size > maxAudio) throw new PlaceInputError("Keep the recording under 2 MB.");
      bytes = Buffer.from(await audio.arrayBuffer());
      if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) audioType = "audio/webm";
      else if (bytes.toString("ascii", 0, 4) === "OggS") audioType = "audio/ogg";
      else if (audio.type.startsWith("audio/mp4") && bytes.toString("ascii", 4, 8) === "ftyp") audioType = "audio/mp4";
      else throw new PlaceInputError("This recording format is unsupported.");
    }
    if (!text && !bytes) throw new PlaceInputError("Write a story or record your voice.");
    const story: Story = {
      id: randomUUID(), label, title, text, position: position as StoryPoint, view,
      status: byAdmin ? "approved" : "pending",
      created_at: new Date().toISOString(),
      ...(byAdmin ? { reviewer: String(form.get("reviewer") ?? "").trim().slice(0, 200) || "Admin", reviewed_at: new Date().toISOString() } : {}),
      ...(form.get("ai_assisted") === "1" ? { ai_assisted: true } : {}),
      ...(source ? { source } : {}),
      ...(audioType ? { audioType } : {}),
    };
    if (bytes) await getClient().send(new PutObjectCommand({
      Bucket: getBucket(), Key: prefix(id) + story.id + ".audio", Body: bytes, ContentType: audioType,
    }));
    await saveStory(id, story);
    await appendAudit({
      actor: byAdmin ? "admin" : "uploader",
      action: byAdmin ? "story.added_by_admin" : "story.submitted",
      place_id: id,
      details: { story: story.id, view, label, has_audio: Boolean(audioType), ai_assisted: Boolean(story.ai_assisted) },
    });
    return Response.json(story, { status: 201 });
  } catch (error) {
    return errorResponse(error, "Could not publish the story.");
  }
}
