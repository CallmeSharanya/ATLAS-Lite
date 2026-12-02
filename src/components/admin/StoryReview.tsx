"use client";

import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/adminClient";
import { STORY_LABELS, storyStatus, type Story, type StoryDecision, type StoryStatus } from "@/lib/stories";

const REVIEWER_KEY = "atlas.reviewer";

const STATUS_STYLE: Record<StoryStatus, string> = {
  pending: "bg-[#fff6dc] text-[#7a5a00]",
  approved: "bg-[#e3f1e8] text-[#1f5c4d]",
  rejected: "bg-[#fff3f0] text-[#8f3428]",
};

/**
 * Admin review of community stories: approve (visitors then see the
 * contributor's label and the reviewer's name) or reject (hidden from visitors).
 * Decisions can be changed later; each one is written to the audit log.
 */
export function StoryReview({ placeId }: { placeId: string }) {
  const [stories, setStories] = useState<Story[] | null>(null);
  const [reviewer, setReviewer] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<StoryStatus | "all">("pending");

  useEffect(() => {
    try {
      setReviewer(localStorage.getItem(REVIEWER_KEY) ?? "");
    } catch {
      // No storage: the reviewer types their name each time.
    }
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      setStories(await adminFetch<Story[]>(`/api/places/${placeId}/stories?review=1`));
    } catch (reason) {
      setStories([]);
      setError(reason instanceof Error ? reason.message : "Could not load stories.");
    }
  }, [placeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(story: Story, decision: StoryDecision) {
    setBusy(story.id);
    setError("");
    try {
      const saved = await adminFetch<Story>(`/api/places/${placeId}/stories/${story.id}`, {
        method: "PATCH",
        body: JSON.stringify({ decision, reviewer, note: notes[story.id] ?? "" }),
      });
      try {
        localStorage.setItem(REVIEWER_KEY, reviewer.trim());
      } catch {
        // Ignore: only a convenience.
      }
      setStories((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the decision.");
    } finally {
      setBusy(null);
    }
  }

  const counts = (stories ?? []).reduce<Record<StoryStatus, number>>(
    (total, story) => ({ ...total, [storyStatus(story)]: total[storyStatus(story)] + 1 }),
    { pending: 0, approved: 0, rejected: 0 }
  );
  const shown = (stories ?? []).filter((story) => filter === "all" || storyStatus(story) === filter);

  return (
    <section className="mt-8 border-t border-[#dce4dc] pt-6">
      <h2 className="text-lg font-bold">Community stories</h2>
      <p className="mt-1 text-sm text-[#5f7167]">
        New stories show to visitors as Unverified until you approve or reject them.
      </p>
      <label className="mt-4 block text-sm font-semibold">
        Reviewer name
        <input
          value={reviewer}
          onChange={(event) => setReviewer(event.target.value)}
          placeholder="Your name, shown on approved stories"
          className="mt-1 min-h-11 w-full rounded-xl border border-[#cbd8ce] px-3 text-sm"
        />
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        {(["pending", "approved", "rejected", "all"] as const).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setFilter(name)}
            className={`min-h-10 rounded-full px-4 text-sm font-bold capitalize ${filter === name ? "bg-[#1f5c4d] text-white" : "bg-[#edf2ee] text-[#375247]"}`}
          >
            {name}
            {name !== "all" && ` (${counts[name]})`}
          </button>
        ))}
      </div>
      {error && <p className="mt-3 rounded-xl border border-[#efc8c0] bg-[#fff3f0] p-3 text-sm text-[#8f3428]">{error}</p>}
      {stories === null ? (
        <p className="mt-4 text-sm text-[#5f7167]">Loading stories…</p>
      ) : shown.length === 0 ? (
        <p className="mt-4 text-sm text-[#5f7167]">No {filter === "all" ? "" : filter + " "}stories.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {shown.map((story) => {
            const status = storyStatus(story);
            return (
              <li key={story.id} className="rounded-2xl border border-[#dce4dc] bg-white p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${STATUS_STYLE[status]}`}>{status}</span>
                  <span className="rounded-full bg-[#edf2ee] px-3 py-1 text-xs font-bold">Claimed: {STORY_LABELS[story.label]}</span>
                  {story.ai_assisted && <span className="rounded-full bg-[#eef0fb] px-3 py-1 text-xs font-bold text-[#36408a]">Gemini draft</span>}
                </div>
                <h3 className="mt-2 font-bold">{story.title}</h3>
                {story.text && <p className="mt-1 whitespace-pre-wrap text-[#2c3a31]">{story.text}</p>}
                {story.source && (
                  <a href={story.source} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[#1f5c4d] underline">
                    {story.source}
                  </a>
                )}
                {story.audioType && (
                  <audio controls preload="none" src={`/api/places/${placeId}/stories?audio=${story.id}`} className="mt-2 w-full" />
                )}
                <p className="mt-2 text-xs text-[#8a9b90]">
                  {story.created_at ? `Sent ${new Date(story.created_at).toLocaleString()}` : "Sent before reviews existed"}
                  {story.reviewer && ` · ${status} by ${story.reviewer}`}
                  {story.review_note && ` · “${story.review_note}”`}
                </p>
                <input
                  value={notes[story.id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [story.id]: event.target.value }))}
                  placeholder="Note (optional, kept in the record)"
                  className="mt-3 min-h-10 w-full rounded-xl border border-[#cbd8ce] px-3 text-sm"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy === story.id || status === "approved"}
                    onClick={() => void decide(story, "approved")}
                    className="min-h-10 rounded-full bg-[#1f5c4d] px-4 font-bold text-white disabled:opacity-40"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy === story.id || status === "rejected"}
                    onClick={() => void decide(story, "rejected")}
                    className="min-h-10 rounded-full border border-[#8f3428] px-4 font-bold text-[#8f3428] disabled:opacity-40"
                  >
                    Disapprove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
