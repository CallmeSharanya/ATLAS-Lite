/**
 * Shared JSON error responses for the API route handlers.
 */

import { NextResponse } from "next/server";
import { GeminiNotConfiguredError, GeminiRequestError } from "./gemini";
import {
  isStorageConfigurationError,
  PlaceAuthError,
  PlaceInputError,
  PlaceNotFoundError,
  PlaceStateError,
} from "./places";

export function errorResponse(error: unknown, fallback: string) {
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }
  if (error instanceof PlaceAuthError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof PlaceNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }
  if (error instanceof PlaceStateError) {
    return NextResponse.json({ error: error.message }, { status: 409 });
  }
  if (error instanceof PlaceInputError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (error instanceof GeminiNotConfiguredError) {
    return NextResponse.json({ error: error.message }, { status: 503 });
  }
  if (error instanceof GeminiRequestError) {
    return NextResponse.json({ error: error.message }, { status: 502 });
  }
  console.error(error);
  if (isStorageConfigurationError(error)) {
    return NextResponse.json(
      { error: "Storage is unavailable. Check AWS credentials, region, and bucket settings." },
      { status: 503 }
    );
  }
  return NextResponse.json({ error: fallback }, { status: 500 });
}

/** Place ids are 8 lowercase hex characters (SPEC section 4). */
export function checkPlaceId(id: string): void {
  if (!/^(?:[0-9a-f]{8}|[0-9a-f]{32})$/.test(id)) throw new PlaceNotFoundError();
}
