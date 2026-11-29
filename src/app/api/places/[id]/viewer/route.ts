import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextResponse } from "next/server";
import { getPlace, PlaceNotFoundError } from "@/lib/places";
import { getBucket, getClient, getJson } from "@/lib/s3";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    if (place.status !== "ready" && !place.pending_refinement) {
      return NextResponse.json({ error: "This place is not ready to view yet." }, { status: 409 });
    }

    const manifest = await getJson<{ kind?: string; horizontal_coverage?: number; initial_yaw?: number; quality?: "dense" | "sparse" | "silhouette"; file?: string; rungs?: Array<{ file?: string }> }>(
      `places/${id}/pkg/${place.manifest_file ?? "manifest.json"}`
    );
    const kind = manifest?.kind === "mesh" || manifest?.kind === "pointcloud" || manifest?.kind === "panorama" ? manifest.kind : "splat";
    const file = kind === "splat" ? manifest?.rungs?.at(-1)?.file : manifest?.file;
    const extension = { panorama: ".jpg", mesh: ".glb", pointcloud: ".ply", splat: ".sog" }[kind];
    if (!file || !file.endsWith(extension)) {
      return NextResponse.json(
        { error: "The generated viewer package is incomplete." },
        { status: 503 }
      );
    }

    const object = { Bucket: getBucket(), Key: `places/${id}/pkg/${file}` };
    if (new URL(request.url).searchParams.get("asset") === "panorama") {
      if (kind !== "panorama") return NextResponse.json({ error: "Panorama not found." }, { status: 404 });
      const asset = await getClient().send(new GetObjectCommand(object));
      if (!asset.Body) return NextResponse.json({ error: "Panorama not found." }, { status: 404 });
      return new Response(asset.Body.transformToWebStream(), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" },
      });
    }
    const sign = (command: GetObjectCommand) => getSignedUrl(getClient(), command, { expiresIn: 3600 });
    const [url, downloadUrl] = await Promise.all([
      kind === "panorama" ? "/api/places/" + encodeURIComponent(id) + "/viewer?asset=panorama&revision=" + encodeURIComponent(file) : sign(new GetObjectCommand(object)),
      kind === "mesh"
        ? sign(new GetObjectCommand({ ...object, ResponseContentDisposition: 'attachment; filename="model.glb"' }))
        : undefined,
    ]);
    return NextResponse.json({
      url,
      downloadUrl,
      kind,
      initial_yaw: kind === "panorama" ? manifest?.initial_yaw : undefined,
      horizontal_coverage: kind === "panorama" ? manifest?.horizontal_coverage : undefined,
      quality: kind === "mesh" ? manifest?.quality : undefined,
      orientation_euler_deg: place.orientation_euler_deg ?? [0, 0, 0],
    });
  } catch (error) {
    if (error instanceof PlaceNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    console.error(error);
    return NextResponse.json({ error: "Unable to load the viewer package" }, { status: 500 });
  }
}
