"use client";

import { useEffect, useState, type ReactNode } from "react";
import { StatusNotice } from "@/components/AtlasShell";
import { adminFetch, AdminRequestError } from "@/lib/adminClient";
import type { NarrationWithAudio } from "@/lib/content";
import {
  CLAIM_LABELS,
  SOURCE_TYPES,
  type Claim,
  type ClaimLabel,
  type Hotspot,
  type Narration,
  type Source,
} from "@/lib/narration";

const inputClass =
  "min-h-11 w-full rounded-xl border border-[#cbd8ce] px-3 text-sm outline-none focus:border-[#1f5c4d]";
const smallButton = "min-h-11 rounded-xl border border-[#cbd8ce] px-4 text-sm font-bold text-[#375247]";
const mainButton = "min-h-11 rounded-xl bg-[#1f5c4d] px-4 text-sm font-bold text-white disabled:opacity-50";

const LABEL_TEXT: Record<ClaimLabel, string> = {
  documented: "Documented",
  oral_tradition: "Oral tradition",
  unverified: "Unverified",
};

function Feedback({ ok, error, details = [] }: { ok: string; error: string; details?: string[] }) {
  if (error) {
    return (
      <StatusNotice>
        {error}
        {details.length > 0 && (
          <ul className="mt-2 list-disc pl-5">
            {details.map((detail) => <li key={detail}>{detail}</li>)}
          </ul>
        )}
      </StatusNotice>
    );
  }
  return ok ? <StatusNotice tone="success">{ok}</StatusNotice> : null;
}

/** Next free id like "h3" or "S2". */
function nextId(prefix: string, ids: string[]): string {
  let n = ids.length + 1;
  while (ids.includes(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

type LinkPreview = { url: string; title: string; site: string; type: Source["type"] };

/**
 * Turn a web address into a source (the server reads the page title). An
 * address already in the list returns the existing source instead.
 */
async function sourceFromLink(url: string, sources: Source[]): Promise<{ source: Source; isNew: boolean }> {
  const preview = await adminFetch<LinkPreview>("/api/admin/link-preview", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
  const existing = sources.find((source) => source.uri_or_note === preview.url || source.uri_or_note === url.trim());
  if (existing) return { source: existing, isNew: false };
  return {
    isNew: true,
    source: {
      id: nextId("S", sources.map((s) => s.id)),
      type: preview.type,
      title: preview.site && !preview.title.includes(preview.site) ? `${preview.title} (${preview.site})` : preview.title,
      uri_or_note: preview.url,
      license_or_permission: "Cited with link",
      retrieved_on: new Date().toISOString().slice(0, 10),
    },
  };
}

/** Save the whole source list (sources.json). */
async function saveSources(placeId: string, sources: Source[]): Promise<void> {
  await adminFetch(`/api/places/${placeId}/sources`, { method: "PUT", body: JSON.stringify(sources) });
}

/** Text box + button: paste a link you have checked, get a saved source. */
function AddFromLink({ onAdd, label = "Add from link" }: { onAdd: (url: string) => Promise<void>; label?: string }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add() {
    setBusy(true);
    setError("");
    try {
      await onAdd(url);
      setUrl("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add that link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          className={inputClass}
          type="url"
          placeholder="https://… (a page you have checked)"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <button className={mainButton} onClick={() => void add()} disabled={busy || !url.trim()}>
          {busy ? "Reading…" : label}
        </button>
      </div>
      {error && <StatusNotice>{error}</StatusNotice>}
    </div>
  );
}

// ---------------------------------------------------------------- Orientation

export function OrientationEditor({
  placeId,
  orientation,
  onChange,
}: {
  placeId: string;
  orientation: [number, number, number];
  onChange: (orientation: [number, number, number]) => void;
}) {
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");

  async function save(next: [number, number, number]) {
    setOk("");
    setError("");
    onChange(next);
    try {
      await adminFetch(`/api/places/${placeId}/meta`, {
        method: "PATCH",
        body: JSON.stringify({ orientation_euler_deg: next }),
      });
      setOk(`Saved orientation ${next.join(", ")}°.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save.");
    }
  }

  const flip = (axis: 0 | 1 | 2) => {
    const next = [...orientation] as [number, number, number];
    next[axis] = (next[axis] + 180) % 360;
    void save(next);
  };

  return (
    <section className="space-y-3">
      <p className="text-sm text-[#5f7167]">
        Scans are often upside down. Turn the scene until it looks right. Set this before placing
        hotspots, because hotspots do not move with it.
      </p>
      <div className="flex flex-wrap gap-2">
        <button className={smallButton} onClick={() => flip(0)}>Flip around X</button>
        <button className={smallButton} onClick={() => flip(1)}>Flip around Y</button>
        <button className={smallButton} onClick={() => flip(2)}>Flip around Z</button>
        <button className={smallButton} onClick={() => void save([0, 0, 0])}>Reset</button>
      </div>
      <p className="text-xs text-[#6d7f73]">Current: {orientation.join(", ")}°</p>
      <Feedback ok={ok} error={error} />
    </section>
  );
}

// ---------------------------------------------------------------- Hotspots

type HotspotIdea = { label: string; look_for: string };

export function HotspotEditor({
  placeId,
  hotspots,
  onChange,
  getPivot,
  llmEnabled,
  requests,
  narrationStatus,
  onWriteNarration,
}: {
  placeId: string;
  hotspots: Hotspot[];
  onChange: (hotspots: Hotspot[]) => void;
  getPivot: (() => [number, number, number]) | null;
  llmEnabled: boolean;
  /** Hotspots added on the view (visitor requests to review), listed with these. */
  requests?: ReactNode;
  /** English narration state of a crosshair hotspot: approved, draft, or none yet. */
  narrationStatus?: (hotspotId: string) => "approved" | "draft" | null;
  /** Open the Narration tab on this hotspot. */
  onWriteNarration?: (hotspotId: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [ideas, setIdeas] = useState<HotspotIdea[]>([]);
  const [asking, setAsking] = useState(false);

  function update(next: Hotspot[]) {
    onChange(next);
    setDirty(true);
    setOk("");
  }

  function placeAtPivot(text: string) {
    if (!getPivot || !text.trim()) return;
    const position = getPivot().map((value) => Number(value.toFixed(4))) as [number, number, number];
    update([...hotspots, { id: nextId("h", hotspots.map((h) => h.id)), label: text.trim(), position }]);
  }

  function addHere() {
    placeAtPivot(label);
    setLabel("");
  }

  async function suggestHotspots() {
    setAsking(true);
    setError("");
    try {
      const result = await adminFetch<{ ideas: HotspotIdea[] }>(`/api/places/${placeId}/suggest-hotspots`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setIdeas(result.ideas);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not get suggestions.");
    } finally {
      setAsking(false);
    }
  }

  async function save() {
    setOk("");
    setError("");
    try {
      await adminFetch(`/api/places/${placeId}/hotspots`, { method: "PUT", body: JSON.stringify(hotspots) });
      setDirty(false);
      setOk("Hotspots saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save.");
    }
  }

  return (
    <section className="space-y-3">
      <p className="rounded-xl bg-[#f2f7f3] p-3 text-sm text-[#375247]">
        <strong>Quickest:</strong> press <strong>Add a hotspot</strong> on the scan, pin the spot and write its
        narration there (Gemini can draft it and find sources). It is approved at once and the worker makes its audio.
      </p>
      <p className="text-sm text-[#5f7167]">
        Or use the crosshair: orbit until it sits on the feature (double-tap or right-drag to move the pivot),
        type a label and add it, then press <strong>Write narration</strong> under it. Without approved narration
        visitors hear nothing.
      </p>
      <div className="flex gap-2">
        <input
          className={inputClass}
          placeholder="Label, e.g. Carved arch"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <button className={mainButton} onClick={addHere} disabled={!getPivot || !label.trim()}>
          Add hotspot here
        </button>
      </div>
      {llmEnabled && (
        <div className="space-y-2">
          <button className={smallButton} onClick={() => void suggestHotspots()} disabled={asking}>
            {asking ? "Thinking…" : "Suggest hotspots with Gemini"}
          </button>
          {ideas.length > 0 && (
            <ul className="space-y-2 rounded-xl border border-dashed border-[#c47a3a] p-3 text-sm">
              <li className="text-xs text-[#6d7f73]">
                Gemini&apos;s ideas (they may be wrong). Find each one in the scan, put the crosshair on it, then press
                Place here. Skip anything you cannot see.
              </li>
              {ideas.map((idea) => (
                <li key={idea.label} className="flex items-start gap-2">
                  <div className="flex-1">
                    <p className="font-bold">{idea.label}</p>
                    {idea.look_for && <p className="text-[#6d7f73]">{idea.look_for}</p>}
                  </div>
                  <button
                    className={mainButton}
                    disabled={!getPivot}
                    onClick={() => {
                      placeAtPivot(idea.label);
                      setIdeas((current) => current.filter((item) => item.label !== idea.label));
                    }}
                  >
                    Place here
                  </button>
                  <button
                    className={smallButton}
                    onClick={() => setIdeas((current) => current.filter((item) => item.label !== idea.label))}
                  >
                    Skip
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ul className="space-y-2">
        {hotspots.map((hotspot, index) => (
          <li key={hotspot.id} className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="w-8 font-mono text-xs text-[#8a9b90]">{hotspot.id}</span>
            <input
              className={inputClass}
              value={hotspot.label}
              onChange={(event) =>
                update(hotspots.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))
              }
            />
            <button
              className={smallButton}
              onClick={() => update(hotspots.filter((_, i) => i !== index))}
              aria-label={`Delete ${hotspot.label}`}
            >
              Delete
            </button>
          </div>
          {onWriteNarration && (
            <div className="flex items-center gap-2 pl-10 text-xs">
              <span className={narrationStatus?.(hotspot.id) === "approved" ? "text-[#1f5c4d]" : "text-[#a0521f]"}>
                {narrationStatus?.(hotspot.id) === "approved"
                  ? "Narration approved (audio made by the worker)"
                  : narrationStatus?.(hotspot.id) === "draft"
                    ? "Narration drafted, not approved: no audio yet"
                    : "No narration yet: visitors hear nothing"}
              </span>
              <button className="font-bold text-[#1f5c4d] underline" onClick={() => onWriteNarration(hotspot.id)}>
                {narrationStatus?.(hotspot.id) ? "Edit narration" : "Write narration"}
              </button>
            </div>
          )}
          </li>
        ))}
      </ul>
      <button className={mainButton} onClick={() => void save()} disabled={!dirty}>
        {dirty ? "Save hotspots" : "Hotspots saved"}
      </button>
      <Feedback ok={ok} error={error} />
      {requests && (
        <div className="space-y-2 border-t border-[#dce4dc] pt-4">
          <h3 className="font-bold">Hotspots added on the view</h3>
          <p className="text-sm text-[#5f7167]">
            Visitors&apos; hotspots and narration arrive here as requests, shown to the public as Unverified until you
            approve them. Each one is marked on the scan; edit, approve or disapprove it here.
          </p>
          {requests}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Sources

export function SourcesEditor({
  placeId,
  sources,
  onChange,
}: {
  placeId: string;
  sources: Source[];
  onChange: (sources: Source[]) => void;
}) {
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");

  function edit(index: number, field: keyof Source, value: string) {
    onChange(sources.map((source, i) => (i === index ? { ...source, [field]: value } : source)));
    setOk("");
  }

  function add() {
    onChange([
      ...sources,
      {
        id: nextId("S", sources.map((s) => s.id)),
        type: "publication",
        title: "",
        uri_or_note: "",
        license_or_permission: "",
        retrieved_on: new Date().toISOString().slice(0, 10),
      },
    ]);
  }

  async function save() {
    setOk("");
    setError("");
    try {
      await adminFetch(`/api/places/${placeId}/sources`, { method: "PUT", body: JSON.stringify(sources) });
      setOk("Sources saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save.");
    }
  }

  return (
    <section className="space-y-4">
      <p className="text-sm text-[#5f7167]">Every documented or oral-tradition claim must cite a source from this list.</p>
      <AddFromLink
        onAdd={async (url) => {
          const { source, isNew } = await sourceFromLink(url, sources);
          if (!isNew) {
            setOk(`Already in the list as ${source.id}.`);
            return;
          }
          const next = [...sources, source];
          await saveSources(placeId, next);
          onChange(next);
          setOk(`Added and saved ${source.id}: ${source.title}. Check the title and type below.`);
        }}
      />
      {sources.map((source, index) => (
        <div key={index} className="space-y-2 rounded-2xl border border-[#e3e9e4] p-3">
          <div className="flex gap-2">
            <input className={`${inputClass} max-w-20 font-mono`} value={source.id} onChange={(e) => edit(index, "id", e.target.value)} aria-label="Source id" />
            <select className={inputClass} value={source.type} onChange={(e) => edit(index, "type", e.target.value)} aria-label="Source type">
              {SOURCE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            <button className={smallButton} onClick={() => onChange(sources.filter((_, i) => i !== index))}>Delete</button>
          </div>
          <input className={inputClass} placeholder="Title" value={source.title} onChange={(e) => edit(index, "title", e.target.value)} />
          <input className={inputClass} placeholder="Link or note (where to find it)" value={source.uri_or_note} onChange={(e) => edit(index, "uri_or_note", e.target.value)} />
          <div className="flex gap-2">
            <input className={inputClass} placeholder="Licence or permission" value={source.license_or_permission} onChange={(e) => edit(index, "license_or_permission", e.target.value)} />
            <input className={`${inputClass} max-w-40`} type="date" value={source.retrieved_on} onChange={(e) => edit(index, "retrieved_on", e.target.value)} aria-label="Retrieved on" />
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <button className={smallButton} onClick={add}>Add source</button>
        <button className={mainButton} onClick={() => void save()}>Save sources</button>
      </div>
      <Feedback ok={ok} error={error} />
    </section>
  );
}

// ---------------------------------------------------------------- Find sources (LLM)

type FindResult = { text: string; citations: { url: string; title: string }[]; searchSuggestionsHtml: string[] };

/**
 * Gemini's grounded search answer for one claim. Shown only to this admin and
 * never saved (Gemini API terms); Google's search suggestions are shown with it.
 */
function FindSourcesPanel({ result, onClose }: { result: FindResult; onClose: () => void }) {
  return (
    <div className="space-y-3 rounded-xl bg-[#f2f7f3] p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="font-bold text-[#1f5c4d]">Search results (not saved)</p>
        <button className="text-xs font-bold text-[#6d7f73] underline" onClick={onClose}>Close</button>
      </div>
      {result.text && <p className="leading-6 text-[#375247]">{result.text}</p>}
      {result.citations.length > 0 ? (
        <ul className="space-y-1">
          {result.citations.map((citation) => (
            <li key={citation.url}>
              <a href={citation.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#1f5c4d] underline">
                {citation.title} ↗
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[#6d7f73]">No web pages were cited.</p>
      )}
      {result.searchSuggestionsHtml.map((html, index) => (
        <iframe
          key={index}
          title="Google search suggestions"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<base target="_blank">${html}`}
          className="h-24 w-full rounded-lg border-0 bg-white"
        />
      ))}
      <p className="text-xs text-[#6d7f73]">
        Open a page and read it yourself. If it really supports the claim, paste the page&apos;s address into
        &quot;Add source from link&quot; below.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Narration

type Suggestion = { claim: number; label: ClaimLabel; source_ids: string[]; reason: string };
type ProposedSource = { url: string; title: string; site: string; type: Source["type"] };
type DraftClaim = { text: string; label: ClaimLabel; proposed: ProposedSource[] };

export function NarrationEditor({
  placeId,
  hotspots,
  sources,
  narrations,
  llmEnabled,
  onSourcesChange,
  onSaved,
  initialHotspotId,
}: {
  placeId: string;
  hotspots: Hotspot[];
  sources: Source[];
  narrations: NarrationWithAudio[];
  llmEnabled: boolean;
  onSourcesChange: (sources: Source[]) => void;
  onSaved: (narration: Narration) => void;
  /** Open on this hotspot (from "Write narration" in the Hotspots tab). */
  initialHotspotId?: string;
}) {
  const [hotspotId, setHotspotId] = useState(
    initialHotspotId && hotspots.some((hotspot) => hotspot.id === initialHotspotId) ? initialHotspotId : hotspots[0]?.id ?? ""
  );
  const [language, setLanguage] = useState("en");
  const [reviewer, setReviewer] = useState("");
  const [claims, setClaims] = useState<Claim[]>([]);
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");
  const [details, setDetails] = useState<string[]>([]);
  const [finding, setFinding] = useState<number | null>(null);
  const [found, setFound] = useState<Record<number, FindResult>>({});
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [drafting, setDrafting] = useState(false);
  // Links Gemini proposed for each claim (already checked by the server), not yet added.
  const [proposed, setProposed] = useState<Record<number, ProposedSource[]>>({});

  const existing =narrations.find((item) => item.hotspot_id === hotspotId && item.language === language);
  const sourceTitle = (id: string) => sources.find((source) => source.id === id)?.title ?? id;

  // Load the saved narration when the hotspot or language changes.
  useEffect(() => {
    setReviewer(existing?.reviewer ?? "");
    setClaims(existing?.claims ?? [{ text: "", label: "unverified", source_ids: [] }]);
    setOk("");
    setError("");
    setDetails([]);
    setFound({});
    setSuggestions([]);
    setProposed({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotspotId, language]);

  if (!hotspots.length) {
    return <p className="text-sm text-[#5f7167]">Add and save a hotspot first.</p>;
  }

  function editClaim(index: number, change: Partial<Claim>) {
    setClaims((current) => current.map((claim, i) => (i === index ? { ...claim, ...change } : claim)));
    setOk("");
  }

  function removeClaim(index: number) {
    setClaims(claims.filter((_, i) => i !== index));
    // Claim numbers shift, so earlier search results and suggestions no longer line up.
    setFound({});
    setSuggestions([]);
    setProposed({});
  }

  async function draftNarration() {
    if (claims.some((claim) => claim.text.trim()) && !window.confirm("Replace the current claims with a new Gemini draft?")) {
      return;
    }
    setDrafting(true);
    setError("");
    setOk("");
    try {
      const result = await adminFetch<{ claims: DraftClaim[]; dropped: number }>(
        `/api/places/${placeId}/draft-narration`,
        { method: "POST", body: JSON.stringify({ hotspot_id: hotspotId, language }) }
      );
      // Sources are only attached when the admin adds them, so start with none.
      setClaims(result.claims.map((claim) => ({ text: claim.text, label: claim.label, source_ids: [] })));
      setProposed(Object.fromEntries(result.claims.map((claim, index) => [index, claim.proposed])));
      setFound({});
      setSuggestions([]);
      setOk(
        `Draft ready. Read every claim, open the proposed links and add only the ones that really support it.` +
          (result.dropped ? ` ${result.dropped} proposed link(s) were dead or off-topic and were removed.` : "")
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not draft the narration.");
    } finally {
      setDrafting(false);
    }
  }

  async function findSources(index: number) {
    setFinding(index);
    setError("");
    try {
      const result = await adminFetch<FindResult>(`/api/places/${placeId}/find-sources`, {
        method: "POST",
        body: JSON.stringify({ claim: claims[index].text }),
      });
      setFound((current) => ({ ...current, [index]: result }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Search failed.");
    } finally {
      setFinding(null);
    }
  }

  async function addLinkToClaim(index: number, url: string) {
    const { source, isNew } = await sourceFromLink(url, sources);
    if (isNew) {
      const next = [...sources, source];
      await saveSources(placeId, next);
      onSourcesChange(next);
    }
    const written = source.type === "publication" || source.type === "archival";
    // Read the latest claim inside the update, so quick repeated adds are not lost.
    setClaims((current) =>
      current.map((claim, i) =>
        i !== index
          ? claim
          : {
              ...claim,
              source_ids: claim.source_ids.includes(source.id) ? claim.source_ids : [...claim.source_ids, source.id],
              label: claim.label === "unverified" ? (written ? "documented" : "oral_tradition") : claim.label,
            }
      )
    );
    setOk(`${isNew ? "Saved new source" : "Using existing source"} ${source.id}: ${source.title}`);
  }

  async function suggest() {
    setSuggesting(true);
    setError("");
    setSuggestions([]);
    try {
      const result = await adminFetch<{ suggestions: Suggestion[] }>(`/api/places/${placeId}/suggest`, {
        method: "POST",
        body: JSON.stringify({ claims: claims.map((claim) => claim.text) }),
      });
      setSuggestions(result.suggestions);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Suggestion failed.");
    } finally {
      setSuggesting(false);
    }
  }

  function applySuggestion(item: Suggestion) {
    editClaim(item.claim, { label: item.label, source_ids: item.source_ids });
    setSuggestions((current) => current.filter((s) => s.claim !== item.claim));
  }

  async function save(status: "draft" | "approved") {
    setOk("");
    setError("");
    setDetails([]);
    try {
      const result = await adminFetch<{ narration: Narration; errors: string[] }>(
        `/api/places/${placeId}/narration/${hotspotId}.${language}`,
        { method: "PUT", body: JSON.stringify({ status, reviewer, claims }) }
      );
      onSaved(result.narration);
      if (status === "approved") setOk("Approved. The worker will make the audio on its next run.");
      else if (result.errors.length) {
        setOk("Draft saved. Fix these before approving:");
        setDetails(result.errors);
      } else setOk("Draft saved. It has no problems and can be approved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save.");
      if (reason instanceof AdminRequestError) setDetails(reason.details);
    }
  }

  const hasText = claims.some((claim) => claim.text.trim());

  return (
    <section className="space-y-4">
      <div className="flex gap-2">
        <select className={inputClass} value={hotspotId} onChange={(e) => setHotspotId(e.target.value)} aria-label="Hotspot">
          {hotspots.map((hotspot) => <option key={hotspot.id} value={hotspot.id}>{hotspot.label}</option>)}
        </select>
        <select className={`${inputClass} max-w-32`} value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
          <option value="en">English</option>
          <option value="hi">Hindi</option>
          <option value="kn">Kannada</option>
        </select>
      </div>
      <p className="text-xs text-[#6d7f73]">
        Status: {existing ? existing.status : "not written yet"}
        {existing?.audio_url ? " · audio ready" : existing?.status === "approved" ? " · audio pending" : ""}
      </p>
      {!llmEnabled ? (
        <StatusNotice tone="info">
          The Gemini tools are off. Add GEMINI_API_KEY to .env.local and restart the server to use them.
        </StatusNotice>
      ) : (
        <button className={smallButton} onClick={() => void draftNarration()} disabled={drafting}>
          {drafting ? "Drafting…" : `Draft this narration with Gemini (${language})`}
        </button>
      )}

      {claims.map((claim, index) => {
        const suggestion = suggestions.find((item) => item.claim === index);
        return (
          <div key={index} className="space-y-2 rounded-2xl border border-[#e3e9e4] p-3">
            <textarea
              className={`${inputClass} min-h-20 py-2`}
              placeholder="One statement, in plain words"
              value={claim.text}
              onChange={(e) => editClaim(index, { text: e.target.value })}
            />
            <div className="flex flex-wrap gap-2">
              <select className={`${inputClass} flex-1`} value={claim.label} onChange={(e) => editClaim(index, { label: e.target.value as ClaimLabel })} aria-label="Evidence label">
                {CLAIM_LABELS.map((label) => <option key={label} value={label}>{LABEL_TEXT[label]}</option>)}
              </select>
              {llmEnabled && (
                <button
                  className={smallButton}
                  onClick={() => void findSources(index)}
                  disabled={finding !== null || !claim.text.trim()}
                >
                  {finding === index ? "Searching…" : "Find sources"}
                </button>
              )}
              <button className={smallButton} onClick={() => removeClaim(index)}>Remove</button>
            </div>

            {found[index] && (
              <FindSourcesPanel
                result={found[index]}
                onClose={() =>
                  setFound((current) => {
                    const next = { ...current };
                    delete next[index];
                    return next;
                  })
                }
              />
            )}

            {suggestion && (
              <div className="space-y-2 rounded-xl border border-dashed border-[#c47a3a] p-3 text-sm">
                <p>
                  <span className="font-bold">Suggested:</span> {LABEL_TEXT[suggestion.label]}
                  {suggestion.source_ids.length > 0 && <> · {suggestion.source_ids.map((id) => `${id} (${sourceTitle(id)})`).join(", ")}</>}
                </p>
                {suggestion.reason && <p className="text-[#6d7f73]">{suggestion.reason}</p>}
                <div className="flex gap-2">
                  <button className={mainButton} onClick={() => applySuggestion(suggestion)}>Apply</button>
                  <button className={smallButton} onClick={() => setSuggestions((current) => current.filter((s) => s.claim !== index))}>Ignore</button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 text-sm">
              {sources.length === 0 && <span className="text-[#6d7f73]">No sources yet.</span>}
              {sources.map((source) => (
                <label key={source.id} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={claim.source_ids.includes(source.id)}
                    onChange={(e) =>
                      editClaim(index, {
                        source_ids: e.target.checked
                          ? [...claim.source_ids, source.id]
                          : claim.source_ids.filter((id) => id !== source.id),
                      })
                    }
                  />
                  {source.id}: {source.title || "untitled"}
                </label>
              ))}
            </div>
            {(proposed[index] ?? []).length > 0 && (
              <ul className="space-y-1 rounded-xl bg-[#fbeedd] p-3 text-sm">
                <li className="text-xs font-bold text-[#8a4d16]">Proposed by Gemini (link works and mentions the place; check it supports the claim)</li>
                {proposed[index].map((source) => (
                  <li key={source.url} className="flex items-center gap-2">
                    <a href={source.url} target="_blank" rel="noopener noreferrer" className="flex-1 font-semibold text-[#1f5c4d] underline">
                      {source.title} ↗
                    </a>
                    <button
                      className={smallButton}
                      onClick={() =>
                        void addLinkToClaim(index, source.url).then(() =>
                          setProposed((current) => ({
                            ...current,
                            [index]: (current[index] ?? []).filter((item) => item.url !== source.url),
                          }))
                        ).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not add."))
                      }
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <AddFromLink label="Add source from link" onAdd={(url) => addLinkToClaim(index, url)} />
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <button
          className={smallButton}
          onClick={() => setClaims([...claims, { text: "", label: "unverified", source_ids: [] }])}
        >
          Add claim
        </button>
        {llmEnabled && (
          <button className={smallButton} onClick={() => void suggest()} disabled={suggesting || !hasText || sources.length === 0}>
            {suggesting ? "Thinking…" : "Suggest labels and sources"}
          </button>
        )}
        {suggestions.length > 1 && (
          <button className={mainButton} onClick={() => suggestions.forEach(applySuggestion)}>Apply all suggestions</button>
        )}
      </div>
      <p className="text-xs text-[#6d7f73]">
        Suggestions only use sources from your saved list and change nothing until you apply them. You still
        approve the narration yourself.
      </p>
      <label className="block text-sm font-bold">
        Reviewer (required to approve)
        <input className={`${inputClass} mt-1 font-normal`} value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <button className={smallButton} onClick={() => void save("draft")}>Save draft</button>
        <button className={mainButton} onClick={() => void save("approved")}>Approve</button>
      </div>
      <Feedback ok={ok} error={error} details={details} />
      {!error && ok && details.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-[#8f3428]">
          {details.map((detail) => <li key={detail}>{detail}</li>)}
        </ul>
      )}
    </section>
  );
}
