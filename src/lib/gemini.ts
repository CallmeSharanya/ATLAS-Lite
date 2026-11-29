/**
 * Minimal Gemini client for the admin source tools, using the Interactions
 * API over plain fetch (no SDK dependency).
 *
 * Grounded results (search answers, their links and search suggestions) may
 * only be shown to the admin who asked and must not be stored (Gemini API
 * terms, "Grounding with Google Search"), so nothing here writes to S3.
 */

import { env } from "./env";
import { extractInteraction, type InteractionResult } from "./citer";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const API_REVISION = "2026-05-20";

export class GeminiNotConfiguredError extends Error {
  constructor() {
    super("The LLM source tools are off. Add GEMINI_API_KEY to .env.local and restart the server.");
    this.name = "GeminiNotConfiguredError";
  }
}

export class GeminiRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiRequestError";
  }
}

export function geminiEnabled(): boolean {
  return env.GEMINI_API_KEY !== "";
}

/** Send one prompt; with `search` the model may use Google Search. */
export async function askGemini(input: string, { search = false } = {}): Promise<InteractionResult> {
  if (!geminiEnabled()) throw new GeminiNotConfiguredError();

  // Google answers 503 when a model is overloaded; one retry usually works.
  let response = await post(input, search);
  if (response.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    response = await post(input, search);
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: { message?: string } }).error?.message ?? "")
        : "";
    // Never echo the key; Google's messages do not contain it.
    throw new GeminiRequestError(
      response.status === 400 || response.status === 403
        ? `Gemini rejected the request (${response.status}). Check GEMINI_API_KEY and GEMINI_MODEL. ${message}`.trim()
        : response.status === 429 && search
          ? "Google Search is not available on this Gemini key's plan right now (quota error). " +
            "Enable billing for the key's Google project, or find pages yourself and use Add from link."
          : response.status === 429
            ? "Gemini's quota for this key is used up for now. Try again later."
            : response.status === 503
              ? `${env.GEMINI_MODEL} is busy at Google right now. Try again in a minute, or set another GEMINI_MODEL.`
              : `Gemini error ${response.status}. ${message}`.trim()
    );
  }
  return extractInteraction(data);
}

function post(input: string, search: boolean): Promise<Response> {
  return fetch(ENDPOINT, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": env.GEMINI_API_KEY,
      "api-revision": API_REVISION,
    },
    body: JSON.stringify({
      model: env.GEMINI_MODEL,
      input,
      ...(search ? { tools: [{ type: "google_search" }] } : {}),
    }),
  }).catch((error: unknown) => {
    throw new GeminiRequestError(
      error instanceof Error && error.name === "TimeoutError"
        ? "Gemini took too long to answer. Try again."
        : "Could not reach Gemini. Check the internet connection."
    );
  });
}
