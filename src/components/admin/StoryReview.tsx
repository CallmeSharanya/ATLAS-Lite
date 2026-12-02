"use client";

import { useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/adminClient";
import { STORY_LABELS, storyStatus, type Story, type StoryDecision, type StoryLabel, type StoryStatus } from "@/lib/stories";

const REVIEWER_KEY = "atlas.reviewer";

const STATUS_STYLE: Record<StoryStatus, string> = {
  pending: "bg-[#fff6dc] text-[#7a5a00]",
  approved: "bg-[#e3f1e8] text-[#1f5c4d]",
  rejected: "bg-[#fff3f0] text-[#8f3428]",
};

const STATUS_TEXT: Record<StoryStatus, string> = {
  pending: "Request · unverified",
  approved: "Approved",
  rejected: "Disapproved",
};

type Draft = { title: string; text: string; label: StoryLabel; source: string };

/** The reviewer name typed on this device (kept for convenience). */
export function savedReviewer(): string {
  try {
    return localStorage.getItem(REVIEWER_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * Hotspots with narration added on the view (by visitors as requests, or by the
 * admin). Requests show as Unverified until the admin approves them; the admin
 * can edit the title, narration, label and source first, or disapprove (hidden
 * from visitors, kept so the decision can change). Every change is audited.
 */
export function StoryReview({
  placeId,
  stories,
  onChange,
  selectedId = null,
  onSelect,
}: {
  placeId: string;
  /** null while loading. */
  stories: Story[] | null;
  onChange: (stories: Story[]) => void;
  /** The hotspot picked on the view: scrolled to and highlighted. */
  selectedId?: string | null;
  /** "Show on view" for one hotspot. */
  onSelect?: (id: string) => void;
}) {
  const [reviewer, setReviewer] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [drafting, setDrafting] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<StoryStatus | "all">("all");
  const items = useRef(new Map<string, HTMLLIElement>());

  useEffect(() => setReviewer(savedReviewer()), []);

  // A pin picked on the view: make sure it is listed, then bring it into view.
  useEffect(() => {
    if (!selectedId || !stories) return;
    const story = stories.find((item) => item.id === selectedId);
    if (!story) return;
    setFilter((current) => (current === "all" || current === storyStatus(story) ? current : "all"));
    window.setTimeout(() => items.current.get(selectedId)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }, [selectedId, stories]);

  function stopEditing(id: string) {
    setEditing((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function send(story: Story, body: Record<string, unknown>) {
    setBusy(story.id);
    setError("");
    try {
      const saved = await adminFetch<Story>(`/api/places/${placeId}/stories/${story.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...body, reviewer, note: notes[story.id] ?? "" }),
      });
      try {
        if (reviewer.trim()) localStorage.setItem(REVIEWER_KEY, reviewer.trim());
      } catch {
        // Only a convenience.
      }
      onChange((stories ?? []).map((item) => (item.id === saved.id ? saved : item)));
      stopEditing(story.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save.");
    } finally {
      setBusy(null);
    }
  }

  function decide(story: Story, decision: StoryDecision) {
    const draft = editing[story.id];
    void send(story, draft ? { decision, edit: draft } : { decision });
  }

  function startEdit(story: Story) {
    setEditing((current) => ({
      ...current,
      [story.id]: { title: story.title, text: story.text, label: story.label, source: story.source ?? "" },
    }));
  }

  // Gemini rewrites the narration for the (possibly corrected) title; the admin checks it before saving.
  async function draftWithGemini(id: string) {
    const draft = editing[id];
    if (!draft?.title.trim()) {
      setError("Give the hotspot a title first.");
      return;
    }
    setDrafting(id);
    setError("");
    try {
      const response = await fetch(`/api/places/${placeId}/stories/suggest`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "draft", title: draft.title.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gemini could not help this time.");
      patchDraft(id, { text: result.text, label: result.label, source: result.source ?? "" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Gemini could not help this time.");
    } finally {
      setDrafting(null);
    }
  }

  function patchDraft(id: string, change: Partial<Draft>) {
    setEditing((current) => ({ ...current, [id]: { ...current[id], ...change } }));
  }

  const counts = (stories ?? []).reduce<Record<StoryStatus, number>>(
    (total, story) => ({ ...total, [storyStatus(story)]: total[storyStatus(story)] + 1 }),
    { pending: 0, approved: 0, rejected: 0 }
  );
  const shown = (stories ?? []).filter((story) => filter === "all" || storyStatus(story) === filter);
  const input = "mt-1 min-h-10 w-full rounded-xl border border-[#cbd8ce] px-3 text-sm";
  const filterText = { all: `All (${stories?.length ?? 0})`, pending: `To review (${counts.pending})`, approved: `Approved (${counts.approved})`, rejected: `Disapproved (${counts.rejected})` };

  return (
    <section className="space-y-3">
      <label className="block text-sm font-semibold">
        Reviewer name
        <input
          value={reviewer}
          onChange={(event) => setReviewer(event.target.value)}
          placeholder="Your name, shown on approved hotspots"
          className={input}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {(["all", "pending", "approved", "rejected"] as const).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setFilter(name)}
            className={`min-h-9 rounded-full px-3 text-xs font-bold ${filter === name ? "bg-[#1f5c4d] text-white" : "bg-[#edf2ee] text-[#375247]"}`}
          >
            {filterText[name]}
          </button>
        ))}
      </div>
      {error && <p className="rounded-xl border border-[#efc8c0] bg-[#fff3f0] p-3 text-sm text-[#8f3428]">{error}</p>}
      {stories === null ? (
        <p className="text-sm text-[#5f7167]">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-[#5f7167]">{filter === "pending" ? "Nothing to review." : "None yet."}</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((story) => {
            const status = storyStatus(story);
            const draft = editing[story.id];
            return (
              <li
                key={story.id}
                ref={(node) => {
                  if (node) items.current.set(story.id, node);
                  else items.current.delete(story.id);
                }}
                className={`rounded-2xl border bg-white p-4 text-sm ${selectedId === story.id ? "border-[#c99a2e] ring-2 ring-[#e8c36a]" : "border-[#dce4dc]"}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLE[status]}`}>{STATUS_TEXT[status]}</span>
                  <span className="rounded-full bg-[#edf2ee] px-3 py-1 text-xs font-bold">{STORY_LABELS[story.label]}</span>
                  {story.ai_assisted && <span className="rounded-full bg-[#eef0fb] px-3 py-1 text-xs font-bold text-[#36408a]">Gemini draft</span>}
                  {onSelect && status !== "rejected" && (
                    <button
                      type="button"
                      onClick={() => onSelect(story.id)}
                      className="ml-auto rounded-full border border-[#1f5c4d] px-3 py-1 text-xs font-bold text-[#1f5c4d]"
                    >
                      {selectedId === story.id ? "Marked on view" : "Show on view"}
                    </button>
                  )}
                </div>
                {draft ? (
                  <div className="mt-3 space-y-2">
                    <label className="block text-xs font-semibold">
                      Title
                      <input value={draft.title} maxLength={100} onChange={(event) => patchDraft(story.id, { title: event.target.value })} className={input} />
                    </label>
                    <button
                      type="button"
                      disabled={drafting === story.id}
                      onClick={() => void draftWithGemini(story.id)}
                      className="min-h-9 rounded-full border border-[#36408a] px-3 text-xs font-bold text-[#36408a] disabled:opacity-50"
                    >
                      {drafting === story.id ? "Drafting…" : "Draft narration with Gemini"}
                    </button>
                    <p className="text-xs text-[#6d7f73]">Gemini may be wrong: read it and open any source before saving.</p>
                    <label className="block text-xs font-semibold">
                      Narration
                      <textarea
                        value={draft.text}
                        maxLength={3000}
                        rows={5}
                        onChange={(event) => patchDraft(story.id, { text: event.target.value })}
                        className={input + " py-2"}
                      />
                    </label>
                    <label className="block text-xs font-semibold">
                      Claim label
                      <select value={draft.label} onChange={(event) => patchDraft(story.id, { label: event.target.value as StoryLabel })} className={input + " bg-white"}>
                        {Object.entries(STORY_LABELS).map(([key, value]) => (
                          <option key={key} value={key}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-semibold">
                      Source link {draft.label === "documented" ? "(required)" : "(optional)"}
                      <input value={draft.source} type="url" maxLength={2048} onChange={(event) => patchDraft(story.id, { source: event.target.value })} className={input} />
                    </label>
                  </div>
                ) : (
                  <>
                    <h3 className="mt-2 font-bold">{story.title}</h3>
                    {story.text && <p className="mt-1 whitespace-pre-wrap text-[#2c3a31]">{story.text}</p>}
                    {story.source && (
                      <a href={story.source} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[#1f5c4d] underline">
                        {story.source}
                      </a>
                    )}
                  </>
                )}
                {story.narration_audio ? (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-[#5f7167]">Narration audio</p>
                    <audio controls preload="none" src={`/api/places/${placeId}/stories?narration=${story.id}`} className="mt-1 w-full" />
                  </div>
                ) : (
                  story.text &&
                  status !== "rejected" && (
                    <p className="mt-2 text-xs text-[#8a9b90]">Narration audio: being made by the worker (it starts on its next run).</p>
                  )
                )}
                {story.audioType && (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-[#5f7167]">Contributor&apos;s recording</p>
                    <audio controls preload="none" src={`/api/places/${placeId}/stories?audio=${story.id}`} className="mt-1 w-full" />
                  </div>
                )}
                <p className="mt-2 text-xs text-[#8a9b90]">
                  {story.created_at ? `Added ${new Date(story.created_at).toLocaleString()}` : "Added before reviews existed"}
                  {story.reviewer && ` · ${status === "rejected" ? "disapproved" : "approved"} by ${story.reviewer}`}
                  {story.edited_at && " · edited by admin"}
                  {story.review_note && ` · “${story.review_note}”`}
                </p>
                <input
                  value={notes[story.id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [story.id]: event.target.value }))}
                  placeholder="Note (optional, kept in the record)"
                  className={input}
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  {draft ? (
                    <>
                      <button
                        type="button"
                        disabled={busy === story.id}
                        onClick={() => decide(story, "approved")}
                        className="min-h-10 rounded-full bg-[#1f5c4d] px-4 font-bold text-white disabled:opacity-40"
                      >
                        Save and approve
                      </button>
                      <button
                        type="button"
                        disabled={busy === story.id}
                        onClick={() => void send(story, { edit: draft })}
                        className="min-h-10 rounded-full border border-[#1f5c4d] px-4 font-bold text-[#1f5c4d] disabled:opacity-40"
                      >
                        Save edits
                      </button>
                      <button type="button" onClick={() => stopEditing(story.id)} className="min-h-10 rounded-full px-4 font-bold text-[#5f7167]">
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busy === story.id || status === "approved"}
                        onClick={() => decide(story, "approved")}
                        className="min-h-10 rounded-full bg-[#1f5c4d] px-4 font-bold text-white disabled:opacity-40"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy === story.id || status === "rejected"}
                        onClick={() => decide(story, "rejected")}
                        className="min-h-10 rounded-full border border-[#8f3428] px-4 font-bold text-[#8f3428] disabled:opacity-40"
                      >
                        Disapprove
                      </button>
                      <button
                        type="button"
                        disabled={busy === story.id}
                        onClick={() => startEdit(story)}
                        className="min-h-10 rounded-full border border-[#cbd8ce] px-4 font-bold text-[#375247] disabled:opacity-40"
                      >
                        Edit
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
