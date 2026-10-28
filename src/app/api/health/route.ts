/**
 * GET /api/health
 *
 * Lists at most 1 object in the bucket to verify the S3 connection,
 * then returns { ok: true, bucket, region }.
 */

import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { listObjects } from "@/lib/s3";

export const runtime = "nodejs";

export async function GET() {
  try {
    // Try listing one object — this proves credentials and bucket access
    await listObjects("", 1);

    return NextResponse.json({
      ok: true,
      bucket: env.S3_BUCKET,
      region: env.AWS_REGION,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Unknown S3 connection error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

