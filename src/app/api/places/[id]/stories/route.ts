import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { checkPlaceId, errorResponse } from "@/lib/api";
import { getPlace, PlaceInputError, PlaceNotFoundError, PlaceStateError, requireUploadCode } from "@/lib/places";
import { getBucket, getClient, getJson, listAllKeys, putJson } from "@/lib/s3";
import type { Story, StoryPoint } from "@/lib/stories";

export const runtime = "nodejs";
const maxAudio = 2 * 1024 * 1024;

async function storyView(id: string) {
  checkPlaceId(id);
  const place = await getPlace(id);
  if (!place) throw new PlaceNotFoundError();
  if (place.status !== "ready" && !place.pending_refinement) throw new PlaceStateError("This scene is still processing.");
  const manifest = await getJson<{ kind?: string }>(`places/${id}/pkg/${place.manifest_file ?? "manifest.json"}`);
  if (manifest?.kind !== "mesh" && manifest?.kind !== "panorama") throw new PlaceStateError("Stories are available on generated models and panoramas.");
  return manifest.kind;
}

function prefix(id: string) {
  return `places/${id}/content/stories/`;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const view = await storyView(id);
    const audioId = new URL(request.url).searchParams.get("audio");
    if (audioId !== null) {
      if (!/^[0-9a-f-]{36}$/.test(audioId)) throw new PlaceNotFoundError();
      const story = await getJson<Story>(prefix(id) + audioId + ".json");
      if (!story?.audioType || story.view !== view) throw new PlaceNotFoundError();
      const range = request.headers.get("range");
      const asset = await getClient().send(new GetObjectCommand({
        Bucket: getBucket(), Key: prefix(id) + audioId + ".audio",
        Range: range && /^bytes=\d*-\d*$/.test(range) ? range : undefined,
      }));
      if (!asset.Body) throw new PlaceNotFoundError();
      const headers = new Headers({ "Content-Type": story.audioType, "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" });
      if (asset.ContentRange) headers.set("Content-Range", asset.ContentRange);
      if (asset.ContentLength !== undefined) headers.set("Content-Length", String(asset.ContentLength));
      return new Response(asset.Body.transformToWebStream(), { status: asset.ContentRange ? 206 : 200, headers });
    }
    const keys = (await listAllKeys(prefix(id))).filter((key) => key.endsWith(".json"));
    const stories: Story[] = [];
    for (let i = 0; i < keys.length; i += 25) {
      const batch = await Promise.all(keys.slice(i, i + 25).map((key) => getJson<Story>(key)));
      stories.push(...batch.filter((story): story is Story => story?.view === view));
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
    requireUploadCode(request.headers.get("x-upload-code"));
    const { id } = await params;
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
    if (label === "documented") {
      let link: URL | undefined;
      try { link = new URL(source); } catch { /* validation below */ }
      if (!link || !["https:", "http:"].includes(link.protocol) || source.length > 2048) throw new PlaceInputError("Add a source link for a documented claim.");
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
      ...(label === "documented" ? { source } : {}),
      ...(audioType ? { audioType } : {}),
    };
    if (bytes) await getClient().send(new PutObjectCommand({
      Bucket: getBucket(), Key: prefix(id) + story.id + ".audio", Body: bytes, ContentType: audioType,
    }));
    await putJson(prefix(id) + story.id + ".json", story);
    return Response.json(story, { status: 201 });
  } catch (error) {
    return errorResponse(error, "Could not publish the story.");
  }
}
