"use client";

import Link from "next/link";
import { useState } from "react";
import { AtlasShell, PrimaryButton, StatusNotice } from "@/components/AtlasShell";

type Upload = { url: string; fields: Record<string, string> };

const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;
const PHOTO_FILE = /\.(jpe?g|png)$/i;

export default function ReconstructPage() {
  const [inside, setInside] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const video = files.length === 1 && VIDEO_FILE.test(files[0].name);
  const photos = files.length >= 3 && files.length <= 20 && files.every((file) => PHOTO_FILE.test(file.name));
  const validFiles = video || (!inside && photos);
  const canSubmit = validFiles && name.trim() && code && !progress;

  async function submit() {
    if (!canSubmit) return;
    setProgress("Preparing upload…");
    setMessage("");
    try {
      const create = await fetch("/api/places/image-create", {
        method: "POST",
        headers: { "content-type": "application/json", "x-upload-code": code },
        body: JSON.stringify({
          name,
          consent: true,
          ...(inside ? { capture_mode: "inside" } : {}),
          ...(video ? { source_type: "video", video_bytes: files[0].size } : { image_count: files.length }),
        }),
      });
      const data = await create.json();
      if (!create.ok) throw new Error(data.error || "Could not create reconstruction.");
      for (const [index, file] of files.entries()) {
        setProgress(video ? "Uploading video…" : "Uploading image " + (index + 1) + " of " + files.length + "…");
        const upload = data.upload[index] as Upload;
        const form = new FormData();
        Object.entries(upload.fields).forEach(([key, value]) => form.append(key, value));
        form.append("file", file);
        const response = await fetch(upload.url, { method: "POST", body: form });
        if (!response.ok) throw new Error(video ? "Storage rejected the video upload." : "Storage rejected image " + (index + 1) + ".");
      }
      const complete = await fetch("/api/places/" + data.id + "/complete-images", {
        method: "POST", headers: { "x-upload-code": code },
      });
      const result = await complete.json();
      if (!complete.ok) throw new Error(result.error || "Could not start reconstruction.");
      window.location.href = "/p/" + data.id;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The reconstruction failed.");
      setProgress("");
    }
  }

  return (
    <AtlasShell eyebrow="Object reconstruction">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <Link href="/" className="text-sm font-bold text-[#1f5c4d]">← Back home</Link>
        <h1 className="mt-8 text-4xl font-bold tracking-tight text-[#18382d]">{inside ? "Create an inside view" : "Create a 3D model"}</h1>
        <p className="mt-4 leading-7 text-[#5f7167]">{inside ? "Stand in one spot and slowly turn the camera through a full circle. Keep the phone at the same height and finish facing where you started." : "Keep the object still and move the camera around it. Capture overlapping views in steady light, with the object clear and filling most of the frame."}</p>
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="mt-8 rounded-3xl border border-[#dce4dc] bg-white p-6 shadow-sm sm:p-8">
          <fieldset disabled={Boolean(progress)} className="space-y-5">
            <fieldset className="flex flex-wrap gap-4 text-sm font-bold text-[#18382d]">
              <legend className="mb-2">Capture type</legend>
              <label><input className="mr-2" type="radio" name="capture" checked={!inside} onChange={() => { setInside(false); setFiles([]); setMessage(""); }} />Object</label>
              <label><input className="mr-2" type="radio" name="capture" checked={inside} onChange={() => { setInside(true); setFiles([]); setMessage(""); }} />Inside view</label>
            </fieldset>
            <label className="block text-sm font-bold">Model name<input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-[#cbd8ce] px-4 font-normal" /></label>
            <label className="block text-sm font-bold">Upload code<input required type="password" value={code} onChange={(event) => setCode(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-[#cbd8ce] px-4 font-normal" /></label>
            <label className="block text-sm font-bold">{inside ? "360° turn video" : "Photos or video"}
              <input type="file" required key={String(inside)} accept={inside ? ".mp4,.m4v,.mov,.webm,video/mp4,video/quicktime,video/webm" : ".jpg,.jpeg,.png,.mp4,.m4v,.mov,.webm,image/jpeg,image/png,video/mp4,video/quicktime,video/webm"} multiple={!inside} onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setMessage(""); }} className="mt-2 block w-full text-sm font-normal" />
            </label>
            <p className="text-sm text-[#5f7167]">{inside ? "Choose one MP4, MOV, M4V, or WebM video." : "Choose 3 to 20 JPG or PNG photos, or one MP4, MOV, M4V, or WebM video."}</p>
            {files.length > 0 && !validFiles && <StatusNotice>{inside ? "Select one fixed-position 360° video." : "Select one video or a set of 3 to 20 photos."}</StatusNotice>}
            <p className="text-sm text-[#5f7167]">Only use media you have permission to share. Anyone with the finished model link can view it.</p>
            {message && <StatusNotice>{message}</StatusNotice>}
            <PrimaryButton type="submit" disabled={!canSubmit}>{progress || "Create model"}</PrimaryButton>
          </fieldset>
          <p role="status" className="sr-only">{progress}</p>
        </form>
      </main>
    </AtlasShell>
  );
}
