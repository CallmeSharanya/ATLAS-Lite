"use client";

import { useRef, useState } from "react";
import CameraCapture from "@/components/CameraCapture";
import { Photo } from "@/components/poster/Photo";
import { PosterFooter } from "@/components/poster/PosterFooter";
import { PosterNav } from "@/components/poster/PosterNav";
import { PosterTitle } from "@/components/poster/PosterTitle";
import { PHOTOS } from "@/components/poster/photos";

type Upload = { url: string; fields: Record<string, string> };

const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;
const PHOTO_FILE = /\.(jpe?g|png)$/i;

const captures = [
  { inside: false, label: "Object", description: "Build a model from photos or video." },
  { inside: true, label: "Inside view", description: "Look around from a single spot." },
] as const;

const fieldClass = "mt-2 min-h-12 w-full rounded-xl border border-cream/25 bg-black/25 px-4 text-cream focus:border-gold-soft focus-visible:outline-2 focus-visible:outline-gold-soft";

export default function ReconstructPage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [inside, setInside] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const video = files.length === 1 && VIDEO_FILE.test(files[0].name);
  const photos = files.length >= 3 && files.length <= 20 && files.every((file) => PHOTO_FILE.test(file.name));
  const validFiles = video || (!inside && photos);
  const canSubmit = validFiles && name.trim() && code && !progress && !cameraActive;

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
    <div className="poster-page min-h-dvh">
      <div className="relative isolate">
        <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden>
          <Photo photo={PHOTOS["gopuram-tank-illustration"]} position="50% 45%" priority />
          <div className="absolute inset-0 bg-gradient-to-b from-night/55 via-night/75 to-night lg:bg-gradient-to-r lg:from-night/55 lg:via-night/75 lg:to-night" />
          <div className="grain" />
        </div>
        <PosterNav />
        <main className="mx-auto grid max-w-6xl gap-8 px-5 pb-16 pt-28 sm:px-8 lg:grid-cols-[1fr_30rem] lg:items-start lg:gap-16 lg:pb-24 lg:pt-36">
          <div className="lg:pt-8">
            <PosterTitle text={inside ? "Create an inside view" : "Create a 3D model"} className="max-w-xl text-[clamp(3rem,9vw,6rem)] leading-none text-gold-pale" stagger={0.025} />
            <p className="serif-italic mt-5 max-w-lg text-xl leading-snug text-cream sm:text-2xl">
              {inside
                ? "Stand in one spot and slowly turn the camera through a full circle. Keep the phone at the same height and finish facing where you started."
                : "Keep the object still and move the camera around it. Capture overlapping views in steady light, with the object clear and filling most of the frame."}
            </p>
          </div>

          <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="min-w-0 rounded-[28px] border border-cream/20 bg-night/85 p-5 text-cream shadow-[0_24px_60px_rgba(0,0,0,0.4)] backdrop-blur-md sm:p-8">
            <fieldset disabled={Boolean(progress)} className="min-w-0 space-y-5">
              <fieldset className="min-w-0">
                <legend className="mb-3 text-sm font-semibold text-gold-pale">Capture type</legend>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  {captures.map((capture) => (
                    <label key={capture.label} className="relative block min-w-0 cursor-pointer">
                      <input
                        className="peer sr-only"
                        type="radio"
                        name="capture"
                        disabled={cameraActive}
                        checked={inside === capture.inside}
                        onChange={() => { setInside(capture.inside); setFiles([]); setMessage(""); }}
                      />
                      <span className="block h-full rounded-xl border border-cream/25 bg-black/20 p-3 transition hover:border-gold-soft/60 peer-checked:border-gold-soft peer-checked:bg-gold-soft/15 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold-soft peer-disabled:opacity-60 sm:p-4">
                        <span className="block text-sm font-semibold text-gold-pale">{capture.label}</span>
                        <span className="mt-1 block text-xs leading-relaxed text-cream/85">{capture.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm font-semibold">
                {inside ? "View name" : "Model name"}
                <input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} />
              </label>
              <label className="block text-sm font-semibold">
                Upload code
                <input required type="password" value={code} onChange={(event) => setCode(event.target.value)} className={fieldClass} />
              </label>
              <div>
                <label htmlFor="capture-files" className="block text-sm font-semibold">{inside ? "360° turn video" : "Photos or video"}</label>
                <input
                  ref={fileInput}
                  id="capture-files"
                  disabled={cameraActive}
                  type="file"
                  key={String(inside)}
                  accept={inside ? ".mp4,.m4v,.mov,.webm,video/mp4,video/quicktime,video/webm" : ".jpg,.jpeg,.png,.mp4,.m4v,.mov,.webm,image/jpeg,image/png,video/mp4,video/quicktime,video/webm"}
                  multiple={!inside}
                  aria-describedby="capture-formats"
                  onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setMessage(""); }}
                  className="mt-2 block w-full min-w-0 rounded-xl border border-dashed border-cream/30 bg-black/25 p-2 text-sm text-cream file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-gold-soft file:px-3 file:py-2 file:font-semibold file:text-night focus-visible:outline-2 focus-visible:outline-gold-soft"
                />
                <p id="capture-formats" className="mt-2 text-xs leading-relaxed text-cream/80">
                  {inside ? "One MP4, MOV, M4V, or WebM video." : "3 to 20 JPG or PNG photos, or one MP4, MOV, M4V, or WebM video."}
                </p>
              </div>
              <CameraCapture
                key={String(inside)}
                videoOnly={inside}
                photoCount={files.filter((file) => PHOTO_FILE.test(file.name)).length}
                onActiveChange={setCameraActive}
                onPhoto={(file) => {
                  if (fileInput.current) fileInput.current.value = "";
                  setFiles((current) => [...current.filter((entry) => PHOTO_FILE.test(entry.name)), file].slice(0, 20));
                  setMessage("");
                }}
                onVideo={(file) => { if (fileInput.current) fileInput.current.value = ""; setFiles([file]); setMessage(""); }}
              />
              {validFiles && <p className="break-all text-sm text-cream/85">{video ? files[0].name + " selected." : files.length + " photos selected."}</p>}
              {files.length > 0 && !validFiles && (
                <p role="alert" className="rounded-xl border border-terracotta/60 bg-temple/45 px-3 py-2 text-sm text-cream">
                  {inside ? "Select one fixed-position 360° video." : "Select one video or a set of 3 to 20 photos."}
                </p>
              )}
              <p className="text-xs leading-relaxed text-cream/80">Only use media you have permission to share. Anyone with the link can view the result.</p>
              {message && <p role="alert" className="rounded-xl border border-terracotta/60 bg-temple/45 px-3 py-2 text-sm text-cream">{message}</p>}
              <button type="submit" disabled={!canSubmit} className="btn-gold w-full">
                {progress || (inside ? "Create 360° view" : "Create model")}
              </button>
            </fieldset>
            <p role="status" className="sr-only">{progress}</p>
          </form>
        </main>
      </div>
      <PosterFooter />
    </div>
  );
}
