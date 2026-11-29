"use client";

import Link from "next/link";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Photo } from "@/components/poster/Photo";
import { PosterFooter } from "@/components/poster/PosterFooter";
import { PosterNav } from "@/components/poster/PosterNav";
import { PosterTitle } from "@/components/poster/PosterTitle";
import { PHOTOS } from "@/components/poster/photos";

/** accuracy is in metres; null when the location was typed in by hand. */
type Location = { lat: number; lng: number; accuracy: number | null };

/** Parse "12.9716, 77.5946" (as copied from Google Maps). */
function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** Plain-language reason for a failed location request. */
function locationErrorMessage(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return "This browser is blocking location for this site. Click the icon at the left of the address bar, set Location to Allow, then try again. Or enter the location yourself below.";
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return "This device could not find its location. On Windows, turn on Settings → Privacy & security → Location (and let desktop apps use it). Or enter the location yourself below.";
  }
  return "Finding your location took too long. Try again, or enter the location yourself below.";
}
type UploadInfo = { url: string; fields: Record<string, string> };

const steps = ["Promise", "Instructions", "Location", "Upload"];

export default function ScanPage() {
  const [step, setStep] = useState(0);
  const [consent, setConsent] = useState(false);
  const [name, setName] = useState("");
  const [uploadCode, setUploadCode] = useState("");
  const [location, setLocation] = useState<Location | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [upload, setUpload] = useState<UploadInfo | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [manualText, setManualText] = useState("");
  const [checking, setChecking] = useState(false);

  const accuracyWarning = location?.accuracy != null && location.accuracy > 100;
  const canContinue = useMemo(() => {
    if (step === 0) return consent;
    if (step === 2) return Boolean(location);
    if (step === 3) return Boolean(name.trim() && uploadCode.trim() && file);
    return true;
  }, [consent, file, location, name, step, uploadCode]);

  function getLocation() {
    setBusy(true);
    setError("");
    if (!window.isSecureContext) {
      setError("Browsers only share location on https:// sites or localhost. Open this page that way, or enter the location yourself below.");
      setBusy(false);
      return;
    }
    if (!navigator.geolocation) {
      setError("Location is not available in this browser. Enter the location yourself below.");
      setBusy(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy });
        setBusy(false);
      },
      (reason) => {
        setError(locationErrorMessage(reason));
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function useManualLocation() {
    const parsed = parseCoordinates(manualText);
    if (!parsed) {
      setError('Enter latitude and longitude like "12.9716, 77.5946".');
      return;
    }
    setError("");
    setLocation({ ...parsed, accuracy: null });
  }

  async function beginUpload() {
    if (!file || !location) return;
    setBusy(true);
    setError("");
    try {
      // Fingerprint the file first; S3 rejects the upload if the bytes it
      // receives do not match (checks the file is not corrupted in transit).
      setChecking(true);
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      setChecking(false);
      const createResponse = await fetch("/api/places", {
        method: "POST",
        headers: { "content-type": "application/json", "x-upload-code": uploadCode },
        body: JSON.stringify({
          name: name.trim(),
          lat: location.lat,
          lng: location.lng,
          ...(location.accuracy != null ? { accuracy_m: location.accuracy } : {}),
          consent: true,
          sha256,
        }),
      });
      const created = await createResponse.json();
      if (createResponse.status === 409) {
        window.location.href = `/p/${created.existing.id}`;
        return;
      }
      if (!createResponse.ok) throw new Error(created.error || "Could not create the scan.");
      setUpload(created.upload);
      await uploadFile(created.id, created.upload);
    } catch (reason) {
      setChecking(false);
      setError(reason instanceof Error ? reason.message : "The upload could not start.");
      setBusy(false);
    }
  }

  function uploadFile(id: string, info: UploadInfo): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", info.url);
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
      };
      request.onerror = () => reject(new Error("The file upload failed. Check your connection and try again."));
      request.onload = async () => {
        if (request.status < 200 || request.status >= 300) {
          reject(new Error("Storage rejected the file upload. Check the file size and try again."));
          return;
        }
        try {
          const complete = await fetch(`/api/places/${id}/complete`, {
            method: "POST",
            headers: { "x-upload-code": uploadCode },
          });
          const result = await complete.json();
          if (!complete.ok) throw new Error(result.error || "The upload could not be completed.");
          localStorage.setItem("myScans", JSON.stringify([...JSON.parse(localStorage.getItem("myScans") || "[]"), id]));
          window.location.href = `/p/${id}`;
          resolve();
        } catch (reason) {
          reject(reason);
        }
      };
      const form = new FormData();
      Object.entries(info.fields).forEach(([key, value]) => form.append(key, value));
      form.append("file", file as File);
      request.send(form);
    });
  }

  const notice = (tone: "info" | "ok" | "error") =>
    `rounded-2xl border px-4 py-3 text-sm ${
      tone === "error"
        ? "border-terracotta-deep/70 bg-temple/40"
        : tone === "info"
          ? "border-gold-soft/50 bg-night/40"
          : "border-[#7fb69a]/50 bg-[#1f5c4d]/40"
    }`;

  return (
    <div className="poster-page relative min-h-dvh overflow-hidden">
      <div className="absolute inset-0">
        <Photo photo={PHOTOS["gopuram-tank-illustration"]} position="50% 40%" drift />
        <div className="absolute inset-0 bg-gradient-to-b from-night/35 via-night/55 to-night" />
        <div className="grain" />
      </div>
      <PosterNav />
      <main className="relative z-10 mx-auto max-w-2xl px-5 pb-20 pt-28 sm:px-8">
        <p className="eyebrow opacity-80">New scan</p>
        <PosterTitle text="Preserve a place" className="mt-3 text-[clamp(3.2rem,12vw,6.5rem)] text-gold-pale" stagger={0.03} />

        <Link href="/reconstruct" className="mt-4 inline-block text-sm font-semibold text-gold-pale underline underline-offset-4">Create from photos or video</Link>

        {/* progress: four bars, only the current label on phones */}
        <div className="mt-8 grid grid-cols-4 gap-2">
          {steps.map((label, index) => (
            <div key={label} className="text-center">
              <div className="h-1 overflow-hidden rounded-full bg-white/20">
                <motion.div
                  className="h-full bg-gold-soft"
                  initial={false}
                  animate={{ width: index <= step ? "100%" : "0%" }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
              <p
                className={`mt-2 text-[10px] font-semibold uppercase tracking-[0.18em] ${
                  index === step ? "text-gold-pale" : "hidden opacity-50 sm:block"
                }`}
              >
                {label}
              </p>
            </div>
          ))}
        </div>

        <section className="relative mt-8 overflow-hidden rounded-[28px] border border-cream/15 bg-night/70 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.4)] backdrop-blur-md sm:p-8">
          <span className="poster-title pointer-events-none absolute -right-2 -top-4 text-[9rem] text-white/[0.06]" aria-hidden>
            {String(step + 1).padStart(2, "0")}
          </span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 }}
              transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              className="relative"
            >
              {step === 0 && (
                <>
                  <h2 className="poster-title text-4xl text-gold-soft">A quick promise</h2>
                  <p className="serif-italic mt-3 text-xl leading-snug opacity-90">
                    Please make sure your scan respects people and the place you are visiting.
                  </p>
                  <label className="mt-7 flex cursor-pointer gap-3 rounded-2xl border border-cream/15 bg-black/30 p-4 text-sm font-semibold leading-6 transition hover:border-gold-soft/60">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-1 size-5 shrink-0 accent-[#e8b55c]"
                    />
                    <span>No identifiable people appear in my scan and I have permission to scan this site.</span>
                  </label>
                </>
              )}
              {step === 1 && (
                <>
                  <h2 className="poster-title text-4xl text-gold-soft">Make the scan</h2>
                  <ol className="mt-6 space-y-4">
                    {[
                      "Open Scaniverse and record a splat scan.",
                      "Move slowly around the place. Overcast light works well.",
                      "Avoid shiny surfaces and people.",
                      "Tap Share → Export Model → PLY, then save the file here.",
                    ].map((item, index) => (
                      <li key={item} className="flex gap-4">
                        <span className="poster-title grid size-9 shrink-0 place-items-center rounded-full bg-gold-soft text-lg text-night">
                          {index + 1}
                        </span>
                        <span className="serif-italic pt-1 text-xl leading-snug">{item}</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {step === 2 && (
                <>
                  <h2 className="poster-title text-4xl text-gold-soft">Where is this place?</h2>
                  <p className="serif-italic mt-3 text-xl leading-snug opacity-90">
                    We use the location only to help visitors find this scan. It is not saved as visitor data.
                  </p>
                  <button onClick={getLocation} disabled={busy} className="btn-ghost mt-7 w-full border-gold-soft text-gold-pale">
                    {busy ? "Finding your location…" : location ? "Update location" : "Use my current location"}
                  </button>
                  {location && (
                    <div className={`mt-4 ${notice(accuracyWarning ? "info" : "ok")}`}>
                      {location.accuracy == null
                        ? `Location entered by hand: ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}.`
                        : accuracyWarning
                          ? `Location found, but accuracy is about ${Math.round(location.accuracy)} m. Consider moving closer to the site.`
                          : `Location ready (about ${Math.round(location.accuracy)} m accuracy).`}
                    </div>
                  )}
                  <details className="mt-5 rounded-2xl border border-cream/15 bg-black/20 p-4 text-sm">
                    <summary className="cursor-pointer font-semibold uppercase tracking-[0.14em] text-gold-pale">
                      Enter the location yourself
                    </summary>
                    <p className="mt-2 leading-6 opacity-80">
                      In Google Maps, right-click (or long-press) the exact spot and tap the numbers at the top to copy them.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <input
                        value={manualText}
                        onChange={(event) => setManualText(event.target.value)}
                        placeholder="12.9716, 77.5946"
                        inputMode="decimal"
                        aria-label="Latitude and longitude"
                        className="poster-field mt-0"
                      />
                      <button onClick={useManualLocation} disabled={!manualText.trim()} className="btn-gold min-h-12 px-5">
                        Use
                      </button>
                    </div>
                  </details>
                </>
              )}
              {step === 3 && (
                <>
                  <h2 className="poster-title text-4xl text-gold-soft">Send the scan</h2>
                  <label className="mt-6 block text-xs font-semibold uppercase tracking-[0.16em]">
                    Place name
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="e.g. Old temple doorway"
                      className="poster-field font-normal normal-case tracking-normal"
                    />
                  </label>
                  <label className="mt-5 block text-xs font-semibold uppercase tracking-[0.16em]">
                    Upload code
                    <input
                      type="password"
                      value={uploadCode}
                      onChange={(event) => setUploadCode(event.target.value)}
                      placeholder="Shared passphrase"
                      className="poster-field font-normal normal-case tracking-normal"
                    />
                  </label>
                  <label className="mt-5 block text-xs font-semibold uppercase tracking-[0.16em]">
                    PLY file
                    <input
                      type="file"
                      accept=".ply"
                      onChange={(event) => setFile(event.target.files?.[0] || null)}
                      className="mt-2 block w-full rounded-xl border border-dashed border-gold-soft/60 bg-black/20 p-4 text-sm font-normal normal-case tracking-normal file:mr-4 file:rounded-full file:border-0 file:bg-gold-soft file:px-4 file:py-2 file:text-xs file:font-bold file:uppercase file:text-night"
                    />
                  </label>
                  {file && (
                    <p className="mt-2 text-sm opacity-80">
                      {file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB
                    </p>
                  )}
                  {upload && (
                    <div className="mt-6">
                      <div className="h-2 overflow-hidden rounded-full bg-white/15">
                        <motion.div className="h-full bg-gold-soft" animate={{ width: `${progress}%` }} transition={{ ease: "easeOut" }} />
                      </div>
                      <p className="eyebrow mt-2 opacity-80">Uploading… {progress}%</p>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
          {error && <div className={`mt-6 ${notice("error")}`}>{error}</div>}
          <div className="relative mt-8 flex gap-3">
            {step > 0 && (
              <button onClick={() => setStep(step - 1)} disabled={busy} className="btn-ghost">
                Back
              </button>
            )}
            <button
              onClick={
                step < 3
                  ? () => {
                      setError("");
                      setStep(step + 1);
                    }
                  : beginUpload
              }
              disabled={!canContinue || (step === 3 && busy)}
              className="btn-gold flex-1"
            >
              {step < 3
                ? canContinue
                  ? "Continue"
                  : "Please complete this step"
                : checking
                  ? "Checking file…"
                  : busy
                    ? "Uploading scan…"
                    : "Upload scan"}
            </button>
          </div>
        </section>
      </main>
      <div className="relative">
        <PosterFooter />
      </div>
    </div>
  );
}
