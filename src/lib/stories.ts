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
};

export type StoryControls = {
  pins: Story[];
  placing: boolean;
  onPlace: (point: StoryPoint) => void;
  onOpen: (id: string) => void;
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
