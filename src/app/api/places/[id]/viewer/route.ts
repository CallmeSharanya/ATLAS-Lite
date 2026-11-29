import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextResponse } from "next/server";
import { getPlace, PlaceNotFoundError } from "@/lib/places";
import { getBucket, getClient, getJson } from "@/lib/s3";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const place = await getPlace(id);
    if (!place) throw new PlaceNotFoundError();
    if (place.status !== "ready" && !place.pending_refinement) {
      return NextResponse.json({ error: "This place is not ready to view yet." }, { status: 409 });
    }

    const manifest = await getJson<{ kind?: string; quality?: "dense" | "sparse" | "silhouette"; file?: string; rungs?: Array<{ file?: string }> }>(
      `places/${id}/pkg/${place.manifest_file ?? "manifest.json"}`
    );
    const kind = manifest?.kind === "mesh" || manifest?.kind === "pointcloud" ? manifest.kind : "splat";
    const file = kind === "splat" ? manifest?.rungs?.at(-1)?.file : manifest?.file;
    const extension = { mesh: ".glb", pointcloud: ".ply", splat: ".sog" }[kind];
    if (!file || !file.endsWith(extension)) {
      return NextResponse.json(
        { error: "The generated viewer package is incomplete." },
        { status: 503 }
      );
    }

    const object = { Bucket: getBucket(), Key: `places/${id}/pkg/${file}` };
    const sign = (command: GetObjectCommand) => getSignedUrl(getClient(), command, { expiresIn: 3600 });
    const [url, downloadUrl] = await Promise.all([
      sign(new GetObjectCommand(object)),
      kind === "mesh"
        ? sign(new GetObjectCommand({ ...object, ResponseContentDisposition: 'attachment; filename="model.glb"' }))
        : undefined,
    ]);
    return NextResponse.json({
      url,
      downloadUrl,
      kind,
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
