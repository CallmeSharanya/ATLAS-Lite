"use client";

import { useState, type FormEvent } from "react";
import { PrimaryButton, StatusNotice } from "@/components/AtlasShell";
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
    <form className="mt-6 border-t border-[#dce4dc] pt-5" onSubmit={submit}>
      <h2 className="text-lg font-bold text-[#18382d]">{rebuildOnly ? "Rebuild this 360° view" : "Add photos to a side"}</h2>
      <fieldset disabled={Boolean(progress)} className="mt-3 space-y-4">
        {!rebuildOnly && <legend className="text-sm text-[#5f7167]">Choose the side you want to improve.</legend>}
        {!rebuildOnly && <>
        <div className="flex flex-wrap gap-2">
          {reconstructionSides.map((option) => {
            const count = previous.filter((batch) => batch.side === option).reduce((total, batch) => total + batch.count, 0);
            return <button key={option} type="button" aria-pressed={side === option} onClick={() => onSide(option)} className={side === option ? "rounded-lg bg-[#1f5c4d] px-3 py-2 text-sm font-bold text-white" : "rounded-lg border border-[#9fb8a6] px-3 py-2 text-sm font-bold text-[#1f5c4d]"}>{option}{count ? " (" + count + ")" : ""}</button>;
          })}
        </div>
        {side && limit > 0 && <>
          <p className="text-sm text-[#5f7167]">Photograph the {side.toLowerCase()} from slightly different angles. Include some of a neighboring side you already captured so the worker can line up the new photos.</p>
          <label className="block text-sm font-bold">JPG or PNG photos (up to {limit})
            <input required className="mt-2 block w-full font-normal" type="file" multiple accept=".jpg,.jpeg,.png,image/jpeg,image/png" onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
          </label>
          {files.length > 0 && !valid && <StatusNotice>Choose up to {limit} JPG or PNG photos.</StatusNotice>}
        </>}
        {limit === 0 && <p className="text-sm">This model has reached its 30 additional photo limit.</p>}
        </>}
        <label className="block text-sm font-bold">Upload code
          <input required className="ml-3 rounded-lg border border-[#9fb8a6] px-3 py-2 font-normal" type="password" value={code} onChange={(event) => setCode(event.target.value)} />
        </label>
        {!rebuildOnly && side && limit > 0 && <PrimaryButton type="submit" disabled={!valid || !code}>{progress || "Update model"}</PrimaryButton>}
        <button type="button" onClick={() => void rebuild()} disabled={!code || Boolean(progress)} className="block text-sm font-bold text-[#1f5c4d] underline disabled:opacity-50">{progress === "Queuing rebuild" ? progress : "Rebuild with existing photos or video"}</button>
        {canConvertToPanorama && <button type="button" onClick={() => void rebuild(true)} disabled={!code || Boolean(progress)} className="block text-sm font-bold text-[#1f5c4d] underline disabled:opacity-50">{progress === "Queuing 360-degree view" ? progress : "Create a 360-degree view from this video"}</button>}
        {error && <StatusNotice>{error}</StatusNotice>}
      </fieldset>
      <p className="sr-only" role="status">{progress}</p>
    </form>
  );
}
