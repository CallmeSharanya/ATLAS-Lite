"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AtlasShell, PrimaryButton, StatusNotice } from "@/components/AtlasShell";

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

  return (
    <AtlasShell eyebrow="Preserve a place">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <Link href="/" className="text-sm font-bold text-[#1f5c4d]">← Back home</Link>
        <div className="mt-8">
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#c47a3a]">New scan</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight text-[#18382d]">Help someone see this place.</h1>
          <div className="mt-8 grid grid-cols-4 gap-2">
            {steps.map((label, index) => <div key={label} className={`h-1.5 rounded-full ${index <= step ? "bg-[#1f5c4d]" : "bg-[#dce4dc]"}`} title={label} />)}
          </div>
          <p className="mt-3 text-sm font-semibold text-[#6d7f73]">Step {step + 1} of 4 · {steps[step]}</p>
        </div>
        <section className="mt-8 rounded-3xl border border-[#dce4dc] bg-white p-6 shadow-[0_8px_24px_rgba(35,65,48,0.06)] sm:p-8">
          {step === 0 && (
            <>
              <h2 className="text-2xl font-bold">A quick promise</h2>
              <p className="mt-3 leading-7 text-[#5f7167]">Please make sure your scan respects people and the place you are visiting.</p>
              <label className="mt-7 flex gap-3 rounded-2xl bg-[#f2f7f3] p-4 text-sm font-semibold leading-6">
                <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 size-5 accent-[#1f5c4d]" />
                <span>No identifiable people appear in my scan and I have permission to scan this site.</span>
              </label>
            </>
          )}
          {step === 1 && (
            <>
              <h2 className="text-2xl font-bold">Make the scan</h2>
              <ol className="mt-6 space-y-4 text-[#5f7167]">
                {["Open Scaniverse and record a splat scan.", "Move slowly around the place. Overcast light works well.", "Avoid shiny surfaces and people.", "Tap Share → Export Model → PLY, then save the file here."].map((item, index) => <li key={item} className="flex gap-4"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#e6f0eb] text-sm font-bold text-[#1f5c4d]">{index + 1}</span><span>{item}</span></li>)}
              </ol>
            </>
          )}
          {step === 2 && (
            <>
              <h2 className="text-2xl font-bold">Where is this place?</h2>
              <p className="mt-3 leading-7 text-[#5f7167]">We use your location only to help visitors find this scan. It is not saved as visitor data.</p>
              <button onClick={getLocation} disabled={busy} className="mt-7 min-h-14 w-full rounded-2xl border-2 border-[#1f5c4d] px-5 py-4 font-bold text-[#1f5c4d] disabled:opacity-50">{busy ? "Finding your location…" : location ? "Update location" : "Use my current location"}</button>
              {location && (
                <div className="mt-4">
                  <StatusNotice tone={accuracyWarning ? "info" : "success"}>
                    {location.accuracy == null
                      ? `Location entered by hand: ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}.`
                      : accuracyWarning
                        ? `Location found, but accuracy is about ${Math.round(location.accuracy)} m. Consider moving closer to the site.`
                        : `Location ready (about ${Math.round(location.accuracy)} m accuracy).`}
                  </StatusNotice>
                </div>
              )}
              <details className="mt-5 rounded-2xl bg-[#f2f7f3] p-4 text-sm">
                <summary className="cursor-pointer font-bold text-[#1f5c4d]">Enter the location yourself</summary>
                <p className="mt-2 leading-6 text-[#5f7167]">
                  In Google Maps, right-click (or long-press) the exact spot and tap the numbers at the top to copy them.
                </p>
                <div className="mt-3 flex gap-2">
                  <input
                    value={manualText}
                    onChange={(event) => setManualText(event.target.value)}
                    placeholder="12.9716, 77.5946"
                    inputMode="decimal"
                    aria-label="Latitude and longitude"
                    className="min-h-12 w-full rounded-xl border border-[#cbd8ce] px-4 outline-none focus:border-[#1f5c4d]"
                  />
                  <button
                    onClick={useManualLocation}
                    disabled={!manualText.trim()}
                    className="min-h-12 rounded-xl bg-[#1f5c4d] px-4 font-bold text-white disabled:opacity-50"
                  >
                    Use
                  </button>
                </div>
              </details>
            </>
          )}
          {step === 3 && (
            <>
              <h2 className="text-2xl font-bold">Send the scan</h2>
              <label className="mt-6 block text-sm font-bold">Place name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Old temple doorway" className="mt-2 min-h-12 w-full rounded-xl border border-[#cbd8ce] px-4 font-normal outline-none focus:border-[#1f5c4d]" /></label>
              <label className="mt-5 block text-sm font-bold">Upload code<input type="password" value={uploadCode} onChange={(event) => setUploadCode(event.target.value)} placeholder="Shared passphrase" className="mt-2 min-h-12 w-full rounded-xl border border-[#cbd8ce] px-4 font-normal outline-none focus:border-[#1f5c4d]" /></label>
              <label className="mt-5 block text-sm font-bold">PLY file<input type="file" accept=".ply" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-2 block w-full rounded-xl border border-dashed border-[#9fb8a6] p-4 text-sm font-normal" /></label>
              {file && <p className="mt-2 text-sm text-[#6d7f73]">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
              {upload && <div className="mt-6"><div className="h-3 overflow-hidden rounded-full bg-[#e6f0eb]"><div className="h-full bg-[#1f5c4d] transition-all" style={{ width: `${progress}%` }} /></div><p className="mt-2 text-sm font-semibold text-[#5f7167]">Uploading… {progress}%</p></div>}
            </>
          )}
          {error && <div className="mt-6"><StatusNotice>{error}</StatusNotice></div>}
          <div className="mt-8 flex gap-3">
            {step > 0 && <button onClick={() => setStep(step - 1)} disabled={busy} className="min-h-14 rounded-2xl border border-[#cbd8ce] px-5 font-bold text-[#375247]">Back</button>}
            <div className="flex-1">{step < 3 ? <PrimaryButton disabled={!canContinue} onClick={() => { setError(""); setStep(step + 1); }}>{canContinue ? "Continue" : "Please complete this step"}</PrimaryButton> : <PrimaryButton onClick={beginUpload} disabled={!canContinue || busy}>{checking ? "Checking file…" : busy ? "Uploading scan…" : "Upload scan"}</PrimaryButton>}</div>
          </div>
        </section>
      </main>
    </AtlasShell>
  );
}
