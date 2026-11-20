"use client";

import { useEffect, useState } from "react";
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

export function HotspotEditor({
  placeId,
  hotspots,
  onChange,
  getPivot,
}: {
  placeId: string;
  hotspots: Hotspot[];
  onChange: (hotspots: Hotspot[]) => void;
  getPivot: (() => [number, number, number]) | null;
}) {
  const [label, setLabel] = useState("");
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);

  function update(next: Hotspot[]) {
    onChange(next);
    setDirty(true);
    setOk("");
  }

  function addHere() {
    if (!getPivot || !label.trim()) return;
    const position = getPivot().map((value) => Number(value.toFixed(4))) as [number, number, number];
    update([...hotspots, { id: nextId("h", hotspots.map((h) => h.id)), label: label.trim(), position }]);
    setLabel("");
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
      <p className="text-sm text-[#5f7167]">
        Orbit until the crosshair sits on the feature (double-tap or right-drag to move the pivot),
        type a label, then add it.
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
      <ul className="space-y-2">
        {hotspots.map((hotspot, index) => (
          <li key={hotspot.id} className="flex items-center gap-2">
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
          </li>
        ))}
      </ul>
      <button className={mainButton} onClick={() => void save()} disabled={!dirty}>
        {dirty ? "Save hotspots" : "Hotspots saved"}
      </button>
      <Feedback ok={ok} error={error} />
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

// ---------------------------------------------------------------- Narration

export function NarrationEditor({
  placeId,
  hotspots,
  sources,
  narrations,
  onSaved,
}: {
  placeId: string;
  hotspots: Hotspot[];
  sources: Source[];
  narrations: NarrationWithAudio[];
  onSaved: (narration: Narration) => void;
}) {
  const [hotspotId, setHotspotId] = useState(hotspots[0]?.id ?? "");
  const [language, setLanguage] = useState("en");
  const [reviewer, setReviewer] = useState("");
  const [claims, setClaims] = useState<Claim[]>([]);
  const [ok, setOk] = useState("");
  const [error, setError] = useState("");
  const [details, setDetails] = useState<string[]>([]);

  const existing = narrations.find((item) => item.hotspot_id === hotspotId && item.language === language);

  // Load the saved narration when the hotspot or language changes.
  useEffect(() => {
    setReviewer(existing?.reviewer ?? "");
    setClaims(existing?.claims ?? [{ text: "", label: "unverified", source_ids: [] }]);
    setOk("");
    setError("");
    setDetails([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotspotId, language]);

  if (!hotspots.length) {
    return <p className="text-sm text-[#5f7167]">Add and save a hotspot first.</p>;
  }

  function editClaim(index: number, change: Partial<Claim>) {
    setClaims(claims.map((claim, i) => (i === index ? { ...claim, ...change } : claim)));
    setOk("");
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

      {claims.map((claim, index) => (
        <div key={index} className="space-y-2 rounded-2xl border border-[#e3e9e4] p-3">
          <textarea
            className={`${inputClass} min-h-20 py-2`}
            placeholder="One statement, in plain words"
            value={claim.text}
            onChange={(e) => editClaim(index, { text: e.target.value })}
          />
          <div className="flex gap-2">
            <select className={inputClass} value={claim.label} onChange={(e) => editClaim(index, { label: e.target.value as ClaimLabel })} aria-label="Evidence label">
              {CLAIM_LABELS.map((label) => <option key={label} value={label}>{LABEL_TEXT[label]}</option>)}
            </select>
            <button className={smallButton} onClick={() => setClaims(claims.filter((_, i) => i !== index))}>Remove</button>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            {sources.length === 0 && <span className="text-[#6d7f73]">No sources yet (add them in Sources).</span>}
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
        </div>
      ))}
      <button className={smallButton} onClick={() => setClaims([...claims, { text: "", label: "unverified", source_ids: [] }])}>
        Add claim
      </button>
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
