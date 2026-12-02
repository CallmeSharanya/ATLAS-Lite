/**
 * Community stories: a pin on a scan (splat, mesh or panorama) with a short
 * story, written or recorded by a contributor. New stories are "pending": the
 * public sees them labelled Unverified until an admin approves or rejects them.
 * No imports, so `npm test` can run the helpers directly.
 */

export type StoryPoint = [number, number, number];
export type StoryLabel = "documented" | "oral_tradition" | "unverified";
export type StoryView = "splat" | "mesh" | "panorama";
export type StoryStatus = "pending" | "approved" | "rejected";
export type StoryDecision = "approved" | "rejected";

export type Story = {
  id: string;
  /** The label the contributor chose; shown only once an admin approves the story. */
  label: StoryLabel;
  title: string;
  text: string;
  position: StoryPoint;
  view: StoryView;
  source?: string;
  audioType?: string;
  /** Missing on stories saved before review existed: treated as pending. */
  status?: StoryStatus;
  created_at?: string;
  /** True when the contributor started from a Gemini draft. */
  ai_assisted?: boolean;
  reviewer?: string;
  reviewed_at?: string;
  review_note?: string;
  /** Set when an admin changed the contributor's text. */
  edited_at?: string;
  /** Not stored: true when the worker's spoken narration matches the current title and text. */
  narration_audio?: boolean;
};

export type StoryControls = {
  pins: Story[];
  placing: boolean;
  onPlace: (point: StoryPoint) => void;
  onOpen: (id: string) => void;
  /** Turn the view to face this story's pin (admin "Show on view"). */
  focus?: string | null;
};

export const STORY_LABELS: Record<StoryLabel, string> = {
  documented: "Documented",
  oral_tradition: "Oral tradition",
  unverified: "Unverified",
};

export function storyStatus(story: Pick<Story, "status">): StoryStatus {
  return story.status === "approved" || story.status === "rejected" ? story.status : "pending";
}

/** What visitors may see: everything except rejected stories. */
export function visibleStories<T extends Pick<Story, "status">>(stories: T[]): T[] {
  return stories.filter((story) => storyStatus(story) !== "rejected");
}

/** Until an admin approves a story, visitors see it as Unverified, whatever label was chosen. */
export function displayLabel(story: Pick<Story, "status" | "label">): StoryLabel {
  return storyStatus(story) === "approved" ? story.label : "unverified";
}

/**
 * Record an admin decision. Approving needs a reviewer name. Throws an Error
 * with a plain-language message when the decision is not allowed.
 */
export function reviewStory(story: Story, decision: unknown, reviewer: unknown, note: unknown, now: string): Story {
  if (decision !== "approved" && decision !== "rejected") {
    throw new Error('Choose "approved" or "rejected".');
  }
  const name = typeof reviewer === "string" ? reviewer.trim().slice(0, 200) : "";
  if (!name) throw new Error("Add your name as the reviewer.");
  if (decision === "approved" && story.label === "documented" && !story.source) {
    throw new Error("A documented story needs a source link before it can be approved.");
  }
  const reason = typeof note === "string" ? note.trim().slice(0, 500) : "";
  return {
    ...story,
    status: decision,
    reviewer: name,
    reviewed_at: now,
    ...(reason ? { review_note: reason } : { review_note: undefined }),
  };
}

export type StoryEdit = { title?: unknown; text?: unknown; label?: unknown; source?: unknown };

/**
 * An admin's correction of a request: title, narration text, claim label and
 * source link. Fields left out keep their value. Throws an Error with a
 * plain-language message when the result would not be a valid story.
 */
export function editStory(story: Story, edit: StoryEdit, now: string): Story {
  const pick = (value: unknown, fallback: string) => (value === undefined ? fallback : String(value ?? "").trim());
  const title = pick(edit.title, story.title);
  const text = pick(edit.text, story.text);
  const label = edit.label === undefined ? story.label : edit.label;
  const source = pick(edit.source, story.source ?? "");
  if (!title || title.length > 100) throw new Error("Give the hotspot a short title (up to 100 characters).");
  if (text.length > 3000) throw new Error("Keep the narration under 3,000 characters.");
  if (!text && !story.audioType) throw new Error("Write the narration text.");
  if (label !== "documented" && label !== "oral_tradition" && label !== "unverified") throw new Error("Choose a claim label.");
  if (source) {
    let link: URL | undefined;
    try {
      link = new URL(source);
    } catch {
      // Reported below.
    }
    if (!link || !["https:", "http:"].includes(link.protocol) || source.length > 2048) throw new Error("The source must be a web link (https://…).");
  }
  if (label === "documented" && !source) throw new Error("Add a source link for a documented claim.");
  return { ...story, title, text, label, source: source || undefined, edited_at: now };
}

export type DraftClaimInput = { text: string; label: string; proposed: Array<{ url: string }> };

/**
 * Turn a Gemini narration draft (several labelled claims) into one story
 * suggestion: the claims as one paragraph, "documented" only when a claim
 * kept a checked source link, else "unverified".
 */
export function storyFromDraft(claims: DraftClaimInput[]): { text: string; label: StoryLabel; source?: string } {
  const text = claims
    .map((claim) => claim.text.trim())
    .filter(Boolean)
    .join(" ")
    .slice(0, 3000);
  const documented = claims.find((claim) => claim.label === "documented" && claim.proposed.length > 0);
  return documented ? { text, label: "documented", source: documented.proposed[0].url } : { text, label: "unverified" };
}
