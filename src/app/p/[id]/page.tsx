"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AtlasShell, StatusNotice } from "@/components/AtlasShell";
import { NarrationSheet } from "@/components/NarrationSheet";
import { SaveOfflineButton } from "@/components/SaveOfflineButton";
import type { PlacePackage } from "@/lib/content";
import { packageStorageKey } from "@/lib/offline";
import type { ViewerMetrics } from "@/components/SplatViewer";

// PlayCanvas only runs in the browser.
const SplatViewer = dynamic(() => import("@/components/SplatViewer"), { ssr: false });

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

function PlacePage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [place, setPlace] = useState<Place | null>(null);
  const [pkg, setPkg] = useState<PlacePackage | null>(null);
  const [offlineCopy, setOfflineCopy] = useState(false);
  const [error, setError] = useState("");
  const [activeHotspot, setActiveHotspot] = useState<string | null>(null);
  const reloadedOnce = useRef(false);

  const loadPackage = useCallback(async () => {
    try {
      const response = await fetch(`/api/places/${id}/package`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load the 3D scene.");
      setPkg(data);
      setOfflineCopy(false);
      try {
        localStorage.setItem(packageStorageKey(id), JSON.stringify(data));
      } catch {
        // Storage may be full or disabled; offline mode then needs the network.
      }
    } catch (reason) {
      // Offline: use the copy stored when the package was last fetched.
      const stored = typeof window !== "undefined" ? localStorage.getItem(packageStorageKey(id)) : null;
      if (stored) {
        setPkg(JSON.parse(stored));
        setOfflineCopy(true);
        return;
      }
      setError(reason instanceof Error ? reason.message : "Could not load the 3D scene.");
    }
  }, [id]);

  const loadPlace = useCallback(async () => {
    try {
      const response = await fetch(`/api/places/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load this place.");
      setPlace(data);
      setError("");
    } catch (reason) {
      // Offline with a saved package: show it as ready.
      const stored = typeof window !== "undefined" ? localStorage.getItem(packageStorageKey(id)) : null;
      if (stored) {
        const saved = JSON.parse(stored) as PlacePackage;
        setPlace({ id, name: saved.meta.name, status: "ready" });
        return;
      }
      setError(reason instanceof Error ? reason.message : "Could not load this place.");
    }
  }, [id]);

  const ready = place?.status === "ready";
  const finished = ready || place?.status === "failed";

  // Poll the status every 5 s until the place is ready or failed.
  useEffect(() => {
    void loadPlace();
  }, [loadPlace]);
  useEffect(() => {
    if (finished) return;
    const timer = window.setInterval(() => void loadPlace(), 5000);
    return () => window.clearInterval(timer);
  }, [loadPlace, finished]);
  useEffect(() => {
    if (ready && !pkg) void loadPackage();
  }, [ready, pkg, loadPackage]);

  // Signed links last an hour; if the first rung fails, fetch fresh links once.
  // Tell the server which quality levels this load used (for per-level storage
  // tiering). Fire-and-forget: it never affects viewing, and fails quietly offline.
  const reportAccess = useCallback(
    (metrics: ViewerMetrics) => {
      const rungs = [...new Set([metrics.firstRung, metrics.finalRung])];
      void fetch(`/api/places/${id}/access`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rungs }),
        keepalive: true,
      }).catch(() => undefined);
    },
    [id]
  );

  const handleLoadError = useCallback(() => {
    if (reloadedOnce.current || offlineCopy) return;
    reloadedOnce.current = true;
    void loadPackage();
  }, [loadPackage, offlineCopy]);

  if (ready && pkg) {
    const hotspot = pkg.hotspots.find((item) => item.id === activeHotspot);
    const budget = Number(searchParams.get("budget"));
    return (
      <main className="fixed inset-0 bg-slate-900">
        <SplatViewer
          rungs={pkg.manifest.rungs.map((rung) => ({ ...rung, url: rung.url ?? "" }))}
          mode={searchParams.get("mode") ?? "adaptive"}
          budgetSec={Number.isFinite(budget) && budget > 0 ? budget : 8}
          debug={searchParams.get("debug") === "1"}
          orientation_euler_deg={pkg.meta.orientation_euler_deg}
          hotspots={pkg.hotspots}
          activeHotspotId={activeHotspot}
          onHotspotClick={setActiveHotspot}
          onLoadError={handleLoadError}
          metricsLabel={id}
          onMetrics={reportAccess}
          startView={pkg.manifest.view}
        />
        <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
          <Link
            href="/"
            className="rounded-full bg-black/60 px-4 py-2 text-sm font-bold text-white shadow-lg"
          >
            ← {pkg.meta.name}
          </Link>
          <SaveOfflineButton placeId={id} pkg={pkg} />
          {offlineCopy && (
            <span className="rounded-full bg-black/60 px-3 py-1 text-xs text-white">Offline copy</span>
          )}
        </div>
        {hotspot && (
          <NarrationSheet
            key={hotspot.id}
            title={hotspot.label}
            narrations={pkg.narrations.filter((item) => item.hotspot_id === hotspot.id)}
            sources={pkg.sources}
            onClose={() => setActiveHotspot(null)}
          />
        )}
      </main>
    );
  }

  const currentIndex =
    place?.status === "awaiting_upload" ? -1 : stages.findIndex((stage) => stage.key === place?.status);

  return (
    <AtlasShell eyebrow="Your place">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <Link href="/" className="text-sm font-bold text-[#1f5c4d]">← Back home</Link>
        {error && <div className="mt-8"><StatusNotice>{error}</StatusNotice><button onClick={() => { setError(""); void (ready ? loadPackage() : loadPlace()); }} className="mt-4 text-sm font-bold text-[#1f5c4d] underline">Try again</button></div>}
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
                {ready ? (
                  <div className="mt-8 rounded-2xl bg-[#e6f0eb] p-5"><p className="font-bold text-[#1f5c4d]">Opening the 3D scene…</p></div>
                ) : !finished && <p className="mt-8 border-t border-[#edf1ed] pt-5 text-sm text-[#6d7f73]">This page checks for updates every 5 seconds.</p>}
              </section>
            )}
          </>
        )}
      </main>
    </AtlasShell>
  );
}

export default function PlaceStatusPage() {
  return (
    <Suspense fallback={<div className="p-8 text-[#5f7167]">Loading…</div>}>
      <PlacePage />
    </Suspense>
  );
}
