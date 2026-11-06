"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AtlasShell, StatusNotice } from "@/components/AtlasShell";

type Place = {
  id: string;
  name: string;
  status: "awaiting_upload" | "uploaded" | "processing" | "ready" | "failed";
};

const stages = [
  { key: "uploaded", label: "Uploaded", copy: "Your scan is safely received." },
  { key: "processing", label: "Processing", copy: "We are preparing the 3D scene." },
  { key: "ready", label: "Ready", copy: "Your place is ready to explore." },
] as const;

export default function PlaceStatusPage() {
  const { id } = useParams<{ id: string }>();
  const [place, setPlace] = useState<Place | null>(null);
  const [error, setError] = useState("");

  const loadPlace = useCallback(async () => {
    try {
      const response = await fetch(`/api/places/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load this place.");
      setPlace(data);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this place.");
    }
  }, [id]);

  useEffect(() => {
    void loadPlace();
    const timer = window.setInterval(() => void loadPlace(), 5000);
    return () => window.clearInterval(timer);
  }, [loadPlace]);

  const currentIndex = place?.status === "awaiting_upload"
    ? -1
    : stages.findIndex((stage) => stage.key === place?.status);

  return (
    <AtlasShell eyebrow="Your place">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <Link href="/" className="text-sm font-bold text-[#1f5c4d]">← Back home</Link>
        {error && <div className="mt-8"><StatusNotice>{error}</StatusNotice><button onClick={() => void loadPlace()} className="mt-4 text-sm font-bold text-[#1f5c4d] underline">Try again</button></div>}
        {!error && !place && <div className="mt-12 animate-pulse rounded-3xl bg-[#e6f0eb] p-8 text-[#5f7167]">Loading your scan…</div>}
        {place && (
          <>
            <p className="mt-10 text-sm font-bold uppercase tracking-[0.18em] text-[#c47a3a]">Scan status</p>
            <h1 className="mt-3 text-4xl font-bold tracking-tight text-[#18382d]">{place.name}</h1>
            {place.status === "failed" ? (
              <div className="mt-8"><StatusNotice>The scan could not be prepared. Please start a new upload or ask the project admin for help.</StatusNotice><Link href="/scan" className="mt-5 inline-block rounded-xl bg-[#1f5c4d] px-5 py-3 text-sm font-bold text-white">Try another upload</Link></div>
            ) : place.status === "awaiting_upload" ? (
              <div className="mt-8"><StatusNotice tone="info">This place is waiting for its scan file. Return to the scan flow to finish uploading.</StatusNotice><Link href="/scan" className="mt-5 inline-block rounded-xl bg-[#1f5c4d] px-5 py-3 text-sm font-bold text-white">Back to scan flow</Link></div>
            ) : (
              <section className="mt-8 rounded-3xl border border-[#dce4dc] bg-white p-6 shadow-[0_8px_24px_rgba(35,65,48,0.06)]">
                <div className="space-y-7">
                  {stages.map((stage, index) => {
                    const complete = index < currentIndex;
                    const active = index === currentIndex;
                    return (
                      <div key={stage.key} className="flex gap-4">
                        <div className={`grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold ${complete || active ? "bg-[#1f5c4d] text-white" : "bg-[#edf2ee] text-[#8a9b90]"}`}>{complete ? "✓" : index + 1}</div>
                        <div><h2 className={`font-bold ${active ? "text-[#1f5c4d]" : "text-[#375247]"}`}>{stage.label}</h2><p className="mt-1 text-sm leading-6 text-[#6d7f73]">{active ? stage.copy : complete ? "Complete." : "Coming next."}</p></div>
                      </div>
                    );
                  })}
                </div>
                {place.status === "ready" ? (
                  <div className="mt-8 rounded-2xl bg-[#e6f0eb] p-5"><p className="font-bold text-[#1f5c4d]">Ready to explore</p><p className="mt-1 text-sm text-[#5f7167]">The adaptive 3D viewer will appear here in the next viewer phase.</p></div>
                ) : <p className="mt-8 border-t border-[#edf1ed] pt-5 text-sm text-[#6d7f73]">This page checks for updates every 5 seconds.</p>}
              </section>
            )}
          </>
        )}
      </main>
    </AtlasShell>
  );
}
