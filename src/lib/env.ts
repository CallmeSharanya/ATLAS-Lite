/**
 * Environment variable loader and validator for Atlas Lite.
 *
 * Reads all required config from process.env (populated by .env.local in dev)
 * and throws a clear error naming every missing variable.
 *
 * Usage: import { env } from "@/lib/env";
 *
 * Variables are loaded lazily on first access so that `next build`
 * can compile the project even without a .env.local file present.
 */

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    return ""; // will be caught by the batch check below
  }
  return value.trim();
}

function optionalEnv(name: string, fallback: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") return fallback;
  return value.trim();
}

export class EnvConfigurationError extends Error {
  constructor(missing: string[]) {
    super(
      `Missing required environment variable(s): ${missing.join(", ")}. ` +
        `Copy .env.example to .env.local and fill in the values.`
    );
    this.name = "EnvConfigurationError";
  }
}

interface Env {
  AWS_REGION: string;
  AWS_ACCESS_KEY_ID: string;
  AWS_SECRET_ACCESS_KEY: string;
  S3_BUCKET: string;
  UPLOAD_CODE: string;
  ADMIN_TOKEN: string;
  NEARBY_RADIUS_M: number;
  DUPLICATE_RADIUS_M: number;
  MAX_UPLOAD_MB: number;
  /** Optional: enables the LLM source tools in the admin editor. */
  GEMINI_API_KEY: string;
  GEMINI_MODEL: string;
  /** Days audit records stay write-once (S3 Object Lock, governance mode); 0 = no lock. */
  AUDIT_LOCK_DAYS: number;
}

function loadEnv(): Env {
  // --- Required variables ---
  const required: Record<string, string> = {
    AWS_REGION: requireEnv("AWS_REGION"),
    AWS_ACCESS_KEY_ID: requireEnv("AWS_ACCESS_KEY_ID"),
    AWS_SECRET_ACCESS_KEY: requireEnv("AWS_SECRET_ACCESS_KEY"),
    S3_BUCKET: requireEnv("S3_BUCKET"),
    UPLOAD_CODE: requireEnv("UPLOAD_CODE"),
    ADMIN_TOKEN: requireEnv("ADMIN_TOKEN"),
  };

  // Collect all missing required vars and throw ONE clear error
  const missing = Object.entries(required)
    .filter(([, v]) => v === "")
    .map(([k]) => k);

  if (missing.length > 0) {
    throw new EnvConfigurationError(missing);
  }

  // --- Optional variables with defaults ---
  return {
    AWS_REGION: required.AWS_REGION,
    AWS_ACCESS_KEY_ID: required.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: required.AWS_SECRET_ACCESS_KEY,
    S3_BUCKET: required.S3_BUCKET,
    UPLOAD_CODE: required.UPLOAD_CODE,
    ADMIN_TOKEN: required.ADMIN_TOKEN,
    NEARBY_RADIUS_M: parseInt(optionalEnv("NEARBY_RADIUS_M", "75"), 10),
    DUPLICATE_RADIUS_M: parseInt(optionalEnv("DUPLICATE_RADIUS_M", "30"), 10),
    MAX_UPLOAD_MB: parseInt(optionalEnv("MAX_UPLOAD_MB", "500"), 10),
    GEMINI_API_KEY: optionalEnv("GEMINI_API_KEY", ""),
    GEMINI_MODEL: optionalEnv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
    AUDIT_LOCK_DAYS: Math.max(0, parseInt(optionalEnv("AUDIT_LOCK_DAYS", "30"), 10) || 0),
  };
}

/**
 * Validated, typed environment config.
 *
 * Uses a lazy proxy so the variables are read from process.env only when
 * a property is first accessed at runtime — NOT at module-import time.
 * This lets `next build` succeed without .env.local.
 */
let _cached: Env | null = null;

export const env: Env = new Proxy({} as Env, {
  get(_target, prop: string) {
    if (!_cached) {
      _cached = loadEnv();
    }
    return _cached[prop as keyof Env];
  },
});
