/**
 * Content types (hotspots, sources, narration) and the shared validation rules
 * from SPEC.md section 4. No imports, so `npm test` can run it directly.
 */

export const CLAIM_LABELS = ["documented", "oral_tradition", "unverified"] as const;
export type ClaimLabel = (typeof CLAIM_LABELS)[number];

export const SOURCE_TYPES = ["archival", "publication", "interview", "community"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export type Hotspot = { id: string; label: string; position: [number, number, number] };

export type Source = {
  id: string;
  type: SourceType;
  title: string;
  uri_or_note: string;
  license_or_permission: string;
  retrieved_on: string;
};

export type Claim = { text: string; label: ClaimLabel; source_ids: string[] };

export type Narration = {
  hotspot_id: string;
  language: string;
  status: "draft" | "approved";
  reviewer: string;
  updated_at?: string;
  claims: Claim[];
};

/** Ids for hotspots and sources: letters, digits, "_" and "-", up to 40 chars. */
export const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
/** Language codes like "en", "hi", "kn" or "en-IN". */
export const LANGUAGE_RE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Check a narration against the rules. Returns a list of plain-language
 * problems; an empty list means it may be approved.
 */
export function validateNarration(narration: Narration, sources: Source[]): string[] {
  const errors: string[] = [];
  const sourceIds = new Set(sources.map((source) => source.id));

  if (narration.status === "approved") {
    if (!narration.reviewer.trim()) errors.push("An approved narration needs a reviewer name.");
    if (narration.claims.length === 0) errors.push("An approved narration needs at least one claim.");
  }

  narration.claims.forEach((claim, index) => {
    const n = index + 1;
    if (!claim.text.trim()) errors.push(`Claim ${n} has no text.`);
    if (!CLAIM_LABELS.includes(claim.label)) {
      errors.push(`Claim ${n} needs a label: documented, oral tradition or unverified.`);
      return;
    }
    if (claim.label !== "unverified" && claim.source_ids.length === 0) {
      errors.push(`Claim ${n} is ${claim.label.replace("_", " ")} and needs at least one source.`);
    }
    for (const id of claim.source_ids) {
      if (!sourceIds.has(id)) errors.push(`Claim ${n} cites unknown source "${id}".`);
    }
  });

  return errors;
}

/**
 * Turn an untrusted request body into a Narration. Throws an Error with a
 * clear message when the shape is wrong. Label and source checks are left to
 * validateNarration so drafts can be saved with those problems.
 */
export function parseNarration(body: unknown, hotspotId: string, language: string): Narration {
  if (!isObject(body)) throw new Error("Narration must be a JSON object.");
  const status = body.status ?? "draft";
  if (status !== "draft" && status !== "approved") {
    throw new Error('Narration status must be "draft" or "approved".');
  }
  if (!Array.isArray(body.claims)) throw new Error("Narration claims must be a list.");
  const claims = body.claims.map((raw, index): Claim => {
    if (!isObject(raw)) throw new Error(`Claim ${index + 1} must be an object.`);
    const sourceIds = raw.source_ids ?? [];
    if (!Array.isArray(sourceIds) || sourceIds.some((id) => typeof id !== "string")) {
      throw new Error(`Claim ${index + 1} source_ids must be a list of source ids.`);
    }
    return {
      text: typeof raw.text === "string" ? raw.text.slice(0, 2000) : "",
      label: raw.label as ClaimLabel,
      source_ids: sourceIds as string[],
    };
  });
  return {
    hotspot_id: hotspotId,
    language,
    status,
    reviewer: typeof body.reviewer === "string" ? body.reviewer.trim().slice(0, 200) : "",
    claims,
  };
}

/** Validate a full hotspot list. Throws an Error naming the first problem. */
export function parseHotspots(body: unknown): Hotspot[] {
  if (!Array.isArray(body)) throw new Error("Hotspots must be a list.");
  const seen = new Set<string>();
  return body.map((raw, index) => {
    const n = index + 1;
    if (!isObject(raw)) throw new Error(`Hotspot ${n} must be an object.`);
    if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) {
      throw new Error(`Hotspot ${n} needs an id made of letters, digits, "_" or "-".`);
    }
    if (seen.has(raw.id)) throw new Error(`Hotspot id "${raw.id}" is used twice.`);
    seen.add(raw.id);
    if (typeof raw.label !== "string" || !raw.label.trim() || raw.label.length > 120) {
      throw new Error(`Hotspot "${raw.id}" needs a label of 1 to 120 characters.`);
    }
    const position = raw.position;
    if (
      !Array.isArray(position) ||
      position.length !== 3 ||
      position.some((value) => typeof value !== "number" || !Number.isFinite(value))
    ) {
      throw new Error(`Hotspot "${raw.id}" needs a position of three numbers.`);
    }
    return { id: raw.id, label: raw.label.trim(), position: position as [number, number, number] };
  });
}

/** Validate a full source list. Throws an Error naming the first problem. */
export function parseSources(body: unknown): Source[] {
  if (!Array.isArray(body)) throw new Error("Sources must be a list.");
  const seen = new Set<string>();
  return body.map((raw, index) => {
    const n = index + 1;
    if (!isObject(raw)) throw new Error(`Source ${n} must be an object.`);
    if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) {
      throw new Error(`Source ${n} needs an id made of letters, digits, "_" or "-".`);
    }
    if (seen.has(raw.id)) throw new Error(`Source id "${raw.id}" is used twice.`);
    seen.add(raw.id);
    if (!SOURCE_TYPES.includes(raw.type as SourceType)) {
      throw new Error(`Source "${raw.id}" type must be archival, publication, interview or community.`);
    }
    if (typeof raw.title !== "string" || !raw.title.trim()) {
      throw new Error(`Source "${raw.id}" needs a title.`);
    }
    const text = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 1000) : "");
    return {
      id: raw.id,
      type: raw.type as SourceType,
      title: text(raw.title),
      uri_or_note: text(raw.uri_or_note),
      license_or_permission: text(raw.license_or_permission),
      retrieved_on: text(raw.retrieved_on),
    };
  });
}
