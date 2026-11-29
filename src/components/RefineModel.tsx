"use client";

import { useState, type FormEvent } from "react";
import { reconstructionSides, type ReconstructionSide } from "@/lib/refinements";

type Props = {
  rebuildOnly?: boolean;
  canConvertToPanorama?: boolean;
  id: string;
  side: ReconstructionSide | null;
  onSide: (side: ReconstructionSide) => void;
  onQueued: () => Promise<void>;
  previous: { side: ReconstructionSide; count: number }[];
};

export default function RefineModel({ id, side, onSide, onQueued, previous, rebuildOnly = false, canConvertToPanorama = false }: Props) {
  const [files, setFiles] = useState<File[]>([]);
  const [code, setCode] = useState("");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const remaining = 30 - previous.reduce((count, batch) => count + batch.count, 0);
  const limit = Math.min(remaining, 5);
  const valid = files.length > 0 && files.length <= limit && files.every((file) => /\.(jpe?g|png)$/i.test(file.name));

  async function rebuild(convertToPanorama = false) {
    if (!code || progress) return;
    setError("");
    setProgress(convertToPanorama ? "Queuing 360-degree view" : "Queuing rebuild");
    try {
      const response = await fetch("/api/places/" + id + "/refine", {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-upload-code": code },
        body: JSON.stringify({ rebuild: true, ...(convertToPanorama ? { capture_mode: "inside" } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not rebuild this model.");
      await onQueued();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not rebuild this model.");
    } finally {
      setProgress("");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!side || !valid || !code || progress) return;
    const form = event.currentTarget;
    setError("");
    setProgress("Preparing photos…");
    const endpoint = "/api/places/" + id + "/refine";
    const headers = { "content-type": "application/json", "x-upload-code": code };
    const request = { side, count: files.length };
    try {
      const create = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(request) });
      const data = await create.json();
      if (!create.ok) throw new Error(data.error || "Could not prepare this upload.");
      for (const [index, file] of files.entries()) {
        setProgress("Uploading photo " + (index + 1) + " of " + files.length + "…");
        const upload = data.upload[index] as { url: string; fields: Record<string, string> };
        const payload = new FormData();
        Object.entries(upload.fields).forEach(([key, value]) => payload.append(key, value));
        payload.append("file", file);
        if (!(await fetch(upload.url, { method: "POST", body: payload })).ok) {
          throw new Error("Storage rejected photo " + (index + 1) + ".");
        }
      }
      const complete = await fetch(endpoint, {
        method: "PATCH", headers, body: JSON.stringify({ ...request, batchId: data.batchId }),
      });
      const result = await complete.json();
      if (!complete.ok) throw new Error(result.error || "Could not queue the model update.");
      form.reset();
      setFiles([]);
      await onQueued();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not upload the photos.");
    } finally {
      setProgress("");
    }
  }

  return (
    <form className="mt-6 rounded-2xl border border-cream/20 bg-night/85 p-5 text-cream sm:p-6" onSubmit={submit}>
      <h2 className="poster-title text-2xl text-gold-pale">{rebuildOnly ? "Rebuild this 360° view" : "Add photos to a side"}</h2>
      <fieldset disabled={Boolean(progress)} className="mt-3 space-y-4">
        {!rebuildOnly && <legend className="text-sm text-cream/85">Choose the side you want to improve.</legend>}
        {!rebuildOnly && <>
        <div className="flex flex-wrap gap-2">
          {reconstructionSides.map((option) => {
            const count = previous.filter((batch) => batch.side === option).reduce((total, batch) => total + batch.count, 0);
            return <button key={option} type="button" aria-pressed={side === option} onClick={() => onSide(option)} className={side === option ? "rounded-lg border border-gold-soft bg-gold-soft/15 px-3 py-2 text-sm font-bold text-gold-pale" : "rounded-lg border border-cream/25 px-3 py-2 text-sm font-bold text-cream hover:border-gold-soft"}>{option}{count ? " (" + count + ")" : ""}</button>;
          })}
        </div>
        {side && limit > 0 && <>
          <p className="text-sm text-cream/85">Photograph the {side.toLowerCase()} from slightly different angles. Include some of a neighboring side you already captured so the worker can line up the new photos.</p>
          <label className="block text-sm font-bold">JPG or PNG photos (up to {limit})
            <input required className="mt-2 block w-full min-w-0 rounded-xl border border-dashed border-cream/30 bg-black/25 p-2 text-sm font-normal file:mr-3 file:rounded-lg file:border-0 file:bg-gold-soft file:px-3 file:py-2 file:font-semibold file:text-night" type="file" multiple accept=".jpg,.jpeg,.png,image/jpeg,image/png" onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
          </label>
          {files.length > 0 && !valid && <p role="alert" className="rounded-lg border border-terracotta/60 bg-temple/45 p-3 text-sm">Choose up to {limit} JPG or PNG photos.</p>}
        </>}
        {limit === 0 && <p className="text-sm">This model has reached its 30 additional photo limit.</p>}
        </>}
        <label className="block text-sm font-bold">Upload code
          <input required className="mt-2 block min-h-12 w-full max-w-sm rounded-xl border border-cream/25 bg-black/25 px-4 font-normal focus-visible:outline-2 focus-visible:outline-gold-soft" type="password" value={code} onChange={(event) => setCode(event.target.value)} />
        </label>
        {!rebuildOnly && side && limit > 0 && <button type="submit" disabled={!valid || !code} className="btn-gold">{progress || "Update model"}</button>}
        <button type="button" onClick={() => void rebuild()} disabled={!code || Boolean(progress)} className="block text-sm font-bold text-gold-pale underline underline-offset-4 disabled:opacity-50">{progress === "Queuing rebuild" ? progress : "Rebuild with existing photos or video"}</button>
        {canConvertToPanorama && <button type="button" onClick={() => void rebuild(true)} disabled={!code || Boolean(progress)} className="block text-sm font-bold text-gold-pale underline underline-offset-4 disabled:opacity-50">{progress === "Queuing 360-degree view" ? progress : "Create a 360-degree view from this video"}</button>}
        {error && <p role="alert" className="rounded-lg border border-terracotta/60 bg-temple/45 p-3 text-sm">{error}</p>}
      </fieldset>
      <p className="sr-only" role="status">{progress}</p>
    </form>
  );
}
