"use client";

import { useRef, useState } from "react";
import CameraCapture from "@/components/CameraCapture";
import { Photo } from "@/components/poster/Photo";
import { PosterFooter } from "@/components/poster/PosterFooter";
import { PosterNav } from "@/components/poster/PosterNav";
import { PosterTitle } from "@/components/poster/PosterTitle";
import { PHOTOS } from "@/components/poster/photos";

type Upload = { url: string; fields: Record<string, string> };
type Mode = "ply" | "object" | "inside";
/** accuracy is in metres; null when the location was typed in by hand. */
type Location = { lat: number; lng: number; accuracy: number | null };

const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;
const PHOTO_FILE = /\.(jpe?g|png)$/i;
const PLY_FILE = /\.ply$/i;

const captures: Array<{ mode: Mode; label: string; description: string }> = [
  { mode: "ply", label: "Scaniverse scan", description: "Upload a PLY exported from Scaniverse." },
  { mode: "object", label: "Video or photos", description: "Build a 3D mesh of an object." },
  { mode: "inside", label: "Inside view", description: "Look around from a single spot." },
];

const COPY: Record<Mode, { title: string; intro: string }> = {
  ply: {
    title: "Upload a Scaniverse scan",
    intro: "Record a splat scan in Scaniverse, then tap Share → Export Model → PLY and upload the file here. Move slowly around the place in even light.",
  },
  object: {
    title: "Create a 3D model",
    intro: "Keep the object still and move the camera around it. Capture overlapping views in steady light, with the object clear and filling most of the frame.",
  },
  inside: {
    title: "Create an inside view",
    intro: "Stand in one spot and slowly turn the camera through a full circle. Keep the phone at the same height and finish facing where you started.",
  },
};

const fieldClass = "mt-2 min-h-12 w-full rounded-xl border border-cream/25 bg-black/25 px-4 text-cream focus:border-gold-soft focus-visible:outline-2 focus-visible:outline-gold-soft";
const fileClass = "mt-2 block w-full min-w-0 rounded-xl border border-dashed border-cream/30 bg-black/25 p-2 text-sm text-cream file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-gold-soft file:px-3 file:py-2 file:font-semibold file:text-night focus-visible:outline-2 focus-visible:outline-gold-soft";

/** Parse "12.9716, 77.5946" (as copied from Google Maps). */
function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

function locationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) return "Location is blocked for this site. Allow it in the browser, or type the coordinates below.";
  if (error.code === error.POSITION_UNAVAILABLE) return "This device could not find its location. Type the coordinates below.";
  return "Finding your location took too long. Try again, or type the coordinates below.";
}

export default function ReconstructPage() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("ply");
  const [cameraActive, setCameraActive] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState("");
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [location, setLocation] = useState<Location | null>(null);
  const [locating, setLocating] = useState(false);
  const [manualText, setManualText] = useState("");

  const inside = mode === "inside";
  const ply = mode === "ply";
  const video = !ply && files.length === 1 && VIDEO_FILE.test(files[0].name);
  const photos = mode === "object" && files.length >= 3 && files.length <= 20 && files.every((file) => PHOTO_FILE.test(file.name));
  const plyFile = ply && files.length === 1 && PLY_FILE.test(files[0].name);
  const validFiles = ply ? plyFile : video || photos;
  // A scan must have a location; an object model is listed in Places only if it has one.
  const canSubmit = validFiles && name.trim() && !progress && !cameraActive && (!ply || location);

  function chooseMode(next: Mode) {
    setMode(next);
    setFiles([]);
    setMessage("");
  }

  function getLocation() {
    setMessage("");
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage("Location needs an https:// page. Type the coordinates below instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy });
        setLocating(false);
      },
      (reason) => {
        setMessage(locationErrorMessage(reason));
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function useManualLocation() {
    const parsed = parseCoordinates(manualText);
    if (!parsed) {
      setMessage('Enter latitude and longitude like "12.9716, 77.5946".');
      return;
    }
    setMessage("");
    setLocation({ ...parsed, accuracy: null });
  }

  async function postForm(upload: Upload, file: File, failure: string) {
    const form = new FormData();
    Object.entries(upload.fields).forEach(([key, value]) => form.append(key, value));
    form.append("file", file);
    const response = await fetch(upload.url, { method: "POST", body: form });
    if (!response.ok) throw new Error(failure);
  }

  /** Scaniverse PLY: checksum, create the place, upload, then queue the splat pipeline. */
  async function submitPly() {
    if (!location) return;
    const file = files[0];
    setProgress("Checking file…");
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    setProgress("Preparing upload…");
    const create = await fetch("/api/places", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        lat: location.lat,
        lng: location.lng,
        ...(location.accuracy != null ? { accuracy_m: location.accuracy } : {}),
        consent: true,
        sha256,
      }),
    });
    const data = await create.json();
    if (create.status === 409) {
      window.location.href = "/p/" + data.existing.id;
      return;
    }
    if (!create.ok) throw new Error(data.error || "Could not create the scan.");
    setProgress("Uploading scan…");
    await postForm(data.upload as Upload, file, "Storage rejected the scan upload. Check the file size and try again.");
    const complete = await fetch("/api/places/" + data.id + "/complete", { method: "POST" });
    const result = await complete.json();
    if (!complete.ok) throw new Error(result.error || "The upload could not be completed.");
    window.location.href = "/p/" + data.id;
  }

  /** Photos or video: the mesh (or panorama) pipeline. */
  async function submitReconstruction() {
    setProgress("Preparing upload…");
    const create = await fetch("/api/places/image-create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        consent: true,
        ...(inside ? { capture_mode: "inside" } : {}),
        ...(!inside && location ? { lat: location.lat, lng: location.lng } : {}),
        ...(video ? { source_type: "video", video_bytes: files[0].size } : { image_count: files.length }),
      }),
    });
    const data = await create.json();
    if (!create.ok) throw new Error(data.error || "Could not create reconstruction.");
    for (const [index, file] of files.entries()) {
      setProgress(video ? "Uploading video…" : "Uploading image " + (index + 1) + " of " + files.length + "…");
      await postForm(data.upload[index] as Upload, file, video ? "Storage rejected the video upload." : "Storage rejected image " + (index + 1) + ".");
    }
    const complete = await fetch("/api/places/" + data.id + "/complete-images", { method: "POST" });
    const result = await complete.json();
    if (!complete.ok) throw new Error(result.error || "Could not start reconstruction.");
    window.location.href = "/p/" + data.id;
  }

  async function submit() {
    if (!canSubmit) return;
    setMessage("");
    try {
      await (ply ? submitPly() : submitReconstruction());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The upload failed.");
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
        <main className="mx-auto grid max-w-6xl gap-8 px-5 pb-16 pt-28 sm:px-8 lg:grid-cols-[1fr_32rem] lg:items-start lg:gap-16 lg:pb-24 lg:pt-36">
          <div className="lg:pt-8">
            <PosterTitle key={mode} text={COPY[mode].title} className="max-w-xl text-[clamp(3rem,9vw,6rem)] leading-none text-gold-pale" stagger={0.025} />
            <p className="serif-italic mt-5 max-w-lg text-xl leading-snug text-cream sm:text-2xl">{COPY[mode].intro}</p>
          </div>

          <form onSubmit={(event) => { event.preventDefault(); void submit(); }} className="min-w-0 rounded-[28px] border border-cream/20 bg-night/85 p-5 text-cream shadow-[0_24px_60px_rgba(0,0,0,0.4)] backdrop-blur-md sm:p-8">
            <fieldset disabled={Boolean(progress)} className="min-w-0 space-y-5">
              <fieldset className="min-w-0">
                <legend className="mb-3 text-sm font-semibold text-gold-pale">Capture type</legend>
                <div className="grid gap-2 sm:grid-cols-3 sm:gap-3">
                  {captures.map((capture) => (
                    <label key={capture.mode} className="relative block min-w-0 cursor-pointer">
                      <input
                        className="peer sr-only"
                        type="radio"
                        name="capture"
                        disabled={cameraActive}
                        checked={mode === capture.mode}
                        onChange={() => chooseMode(capture.mode)}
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
                {ply ? "Place name" : inside ? "View name" : "Model name"}
                <input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} />
              </label>

              {!inside && (
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Location {ply ? "" : <span className="font-normal text-cream/70">(optional — shows it in Places)</span>}</p>
                  <button type="button" onClick={getLocation} disabled={locating} className="btn-ghost mt-2 w-full">
                    {locating ? "Finding your location…" : location ? "Update location" : "Use my current location"}
                  </button>
                  <div className="mt-2 flex gap-2">
                    <input
                      value={manualText}
                      onChange={(event) => setManualText(event.target.value)}
                      placeholder="or type 12.9716, 77.5946"
                      inputMode="decimal"
                      aria-label="Latitude and longitude"
                      className={fieldClass + " mt-0 min-w-0 flex-1"}
                    />
                    <button type="button" onClick={useManualLocation} disabled={!manualText.trim()} className="btn-gold min-h-12 px-5">
                      Use
                    </button>
                  </div>
                  {location && (
                    <p className="mt-2 text-xs text-cream/80">
                      Location set: {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
                      {location.accuracy != null && ` (about ${Math.round(location.accuracy)} m)`}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="capture-files" className="block text-sm font-semibold">
                  {ply ? "PLY file" : inside ? "360° turn video" : "Photos or video"}
                </label>
                <input
                  ref={fileInput}
                  id="capture-files"
                  disabled={cameraActive}
                  type="file"
                  key={mode}
                  accept={
                    ply
                      ? ".ply"
                      : inside
                        ? ".mp4,.m4v,.mov,.webm,video/mp4,video/quicktime,video/webm"
                        : ".jpg,.jpeg,.png,.mp4,.m4v,.mov,.webm,image/jpeg,image/png,video/mp4,video/quicktime,video/webm"
                  }
                  multiple={mode === "object"}
                  aria-describedby="capture-formats"
                  onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setMessage(""); }}
                  className={fileClass}
                />
                <p id="capture-formats" className="mt-2 text-xs leading-relaxed text-cream/80">
                  {ply ? "One .ply file exported from Scaniverse." : inside ? "One MP4, MOV, M4V, or WebM video." : "One MP4, MOV, M4V, or WebM video, or 3 to 20 JPG or PNG photos."}
                </p>
              </div>
              {!ply && (
                <CameraCapture
                  key={mode}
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
              )}
              {validFiles && (
                <p className="break-all text-sm text-cream/85">
                  {ply || video ? files[0].name + " (" + (files[0].size / 1024 / 1024).toFixed(1) + " MB) selected." : files.length + " photos selected."}
                </p>
              )}
              {files.length > 0 && !validFiles && (
                <p role="alert" className="rounded-xl border border-terracotta/60 bg-temple/45 px-3 py-2 text-sm text-cream">
                  {ply ? "Select one .ply file." : inside ? "Select one fixed-position 360° video." : "Select one video or a set of 3 to 20 photos."}
                </p>
              )}
              <p className="text-xs leading-relaxed text-cream/80">Only use media you have permission to share, with no identifiable people. Anyone with the link can view the result.</p>
              {message && <p role="alert" className="rounded-xl border border-terracotta/60 bg-temple/45 px-3 py-2 text-sm text-cream">{message}</p>}
              <button type="submit" disabled={!canSubmit} className="btn-gold w-full">
                {progress || (ply ? (location ? "Upload scan" : "Add a location to upload") : inside ? "Create 360° view" : "Create model")}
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
