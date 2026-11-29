"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import ReconstructionPage from "@/components/ReconstructionPage";
import { NarrationSheet } from "@/components/NarrationSheet";
import { SaveOfflineButton } from "@/components/SaveOfflineButton";
import { AnimatePresence, motion } from "motion/react";
import { Photo } from "@/components/poster/Photo";
import { PlaceIntro } from "@/components/poster/PlaceIntro";
import { PosterFooter } from "@/components/poster/PosterFooter";
import { PosterNav } from "@/components/poster/PosterNav";
import { PosterTitle } from "@/components/poster/PosterTitle";
import { paletteFor } from "@/components/poster/palette";
import { PHOTOS } from "@/components/poster/photos";
import type { PlacePackage } from "@/lib/content";
import { packageStorageKey } from "@/lib/offline";
import type { ViewerMetrics } from "@/components/SplatViewer";

// PlayCanvas only runs in the browser.
const SplatViewer = dynamic(() => import("@/components/SplatViewer"), { ssr: false });

type Place = {
  id: string;
  name: string;
  source_type?: "ply" | "images" | "video";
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
  const [sceneShown, setSceneShown] = useState(false);
  const mountedAt = useRef(Date.now());
  const handleFirstFrame = useCallback(() => {
    const wait = Math.max(0, 1600 - (Date.now() - mountedAt.current));
    window.setTimeout(() => setSceneShown(true), wait);
  }, []);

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

  const isReconstruction = place?.source_type === "images" || place?.source_type === "video";
  const ready = place?.status === "ready";
  const finished = ready || place?.status === "failed";

  // Poll the status every 5 s until the place is ready or failed.
  useEffect(() => {
    void loadPlace();
  }, [loadPlace]);
  useEffect(() => {
    if (finished || isReconstruction) return;
    const timer = window.setInterval(() => void loadPlace(), 5000);
    return () => window.clearInterval(timer);
  }, [loadPlace, finished, isReconstruction]);
  useEffect(() => {
    if (ready && !pkg && !isReconstruction) void loadPackage();
  }, [ready, pkg, loadPackage, isReconstruction]);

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

  if (isReconstruction) return <ReconstructionPage />;

  if (ready && pkg) {
    const hotspot = pkg.hotspots.find((item) => item.id === activeHotspot);
    const budget = Number(searchParams.get("budget"));
    return (
      <main className="fixed inset-0 bg-[#140e0c]">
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
          onFirstFrame={handleFirstFrame}
          startView={pkg.manifest.view}
        />

        {/* running head: place name and save-for-offline */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 bg-gradient-to-b from-[#140e0c]/75 to-transparent p-4 pb-14 sm:p-6">
          <Link href="/" className="pointer-events-auto group flex min-w-0 items-center gap-3 text-cream">
            <span className="grid size-10 shrink-0 place-items-center rounded-full border border-cream/50 text-lg transition duration-500 group-hover:-translate-x-0.5 group-hover:bg-cream/10">
              ←
            </span>
            <span className="min-w-0">
              <span className="eyebrow block text-[10px] text-cream/70">Atlas</span>
              <span className="poster-title block max-w-[44vw] truncate text-2xl text-gold-pale sm:max-w-[55vw] sm:text-3xl">{pkg.meta.name}</span>
            </span>
          </Link>
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            <SaveOfflineButton placeId={id} pkg={pkg} />
            {offlineCopy && (
              <span className="bg-[#140e0c]/70 px-3 py-1 serif-italic rounded-full text-sm text-cream">
                Offline copy
              </span>
            )}
          </div>
        </div>

        {pkg.hotspots.length > 0 && !hotspot && sceneShown && (
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.2, delay: 0.8 }}
            className="pointer-events-none absolute inset-x-0 bottom-6 z-10 px-6 text-center serif-italic text-xl text-cream [text-shadow:0_2px_10px_rgba(0,0,0,0.7)]"
          >
            Drag to walk around · tap a glowing spot to hear its story
          </motion.p>
        )}

        <AnimatePresence>
          {hotspot && (
            <NarrationSheet
              key={hotspot.id}
              title={hotspot.label}
              narrations={pkg.narrations.filter((item) => item.hotspot_id === hotspot.id)}
              sources={pkg.sources}
              onClose={() => setActiveHotspot(null)}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>{!sceneShown && <PlaceIntro key="intro" id={id} name={pkg.meta.name} />}</AnimatePresence>
      </main>
    );
  }

  // Ready, package still loading: show the intro poster straight away (no flash).
  if (ready && !pkg && !error && place) {
    return (
      <main className="fixed inset-0 bg-[#140e0c]">
        <PlaceIntro id={id} name={place.name} />
      </main>
    );
  }

  // First load: a plain dark screen (it usually turns straight into the viewer).
  if (!place && !error) {
    return (
      <main className="poster-page fixed inset-0 grid place-items-center">
        <p className="serif-italic animate-pulse text-2xl text-cream/80">Finding this place…</p>
      </main>
    );
  }

  const currentIndex =
    place?.status === "awaiting_upload" ? -1 : stages.findIndex((stage) => stage.key === place?.status);
  const palette = paletteFor(id);

  return (
    <div className="poster-page relative min-h-dvh overflow-hidden">
      <div className="absolute inset-0">
        <Photo photo={PHOTOS["rock-temple-dusk"]} position="60% 40%" drift />
        <div className="absolute inset-0 bg-gradient-to-r from-night/90 via-night/55 to-night/5" />
        <div className="absolute inset-0 bg-gradient-to-t from-night via-transparent to-night/40" />
        <div className="grain" />
      </div>
      <PosterNav />
      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-28 sm:px-8">
        <div className="max-w-2xl">
          {error && (
            <div className="rounded-2xl border border-terracotta-deep/60 bg-night/60 p-5 backdrop-blur-sm">
              <p>{error}</p>
              <button
                onClick={() => {
                  setError("");
                  void (ready ? loadPackage() : loadPlace());
                }}
                className="draw-link mt-3 text-xs font-bold uppercase tracking-[0.16em] text-gold-pale"
              >
                Try again
              </button>
            </div>
          )}
          {place && (
            <>
              <p className="eyebrow opacity-80">Scan status</p>
              <PosterTitle
                text={place.name}
                className="mt-3 break-words text-[clamp(3.2rem,12vw,6.5rem)]"
                style={{ color: palette.title }}
                stagger={0.03}
              />
              {place.status === "failed" ? (
                <div className="mt-8 rounded-[24px] border border-terracotta-deep/60 bg-night/60 p-6 backdrop-blur-sm">
                  <p className="serif-italic text-xl">
                    This scan could not be prepared. Please upload it again, or ask the project admin for help.
                  </p>
                  <Link href="/scan" className="btn-gold mt-5">
                    Try another upload
                  </Link>
                </div>
              ) : place.status === "awaiting_upload" ? (
                <div className="mt-8 rounded-[24px] border border-cream/20 bg-night/60 p-6 backdrop-blur-sm">
                  <p className="serif-italic text-xl">
                    This place is waiting for its scan file. Go back to the scan flow to finish uploading.
                  </p>
                  <Link href="/scan" className="btn-gold mt-5">
                    Back to the scan
                  </Link>
                </div>
              ) : (
                <section className="mt-10 space-y-3">
                  {stages.map((stage, index) => {
                    const complete = index < currentIndex;
                    const active = index === currentIndex;
                    return (
                      <motion.div
                        key={stage.key}
                        initial={{ opacity: 0, x: -16 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.7, delay: 0.3 + index * 0.12, ease: [0.22, 1, 0.36, 1] }}
                        className={`flex items-center gap-5 rounded-[22px] border p-5 backdrop-blur-sm ${
                          active ? "border-gold-soft/80 bg-night/60" : "border-cream/15 bg-night/40"
                        }`}
                      >
                        <span
                          className={`poster-title grid size-14 shrink-0 place-items-center rounded-full text-2xl ${
                            complete || active ? "bg-gold-soft text-night" : "border border-cream/30 text-cream/60"
                          } ${active && !complete ? "animate-pulse" : ""}`}
                        >
                          {complete ? "✓" : String(index + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <h2 className={`poster-title text-3xl ${active || complete ? "text-gold-pale" : "text-cream/60"}`}>
                            {stage.label}
                          </h2>
                          <p className="serif-italic mt-1 text-lg opacity-85">
                            {active ? stage.copy : complete ? "Done." : "Coming next."}
                          </p>
                        </div>
                      </motion.div>
                    );
                  })}
                  {!finished && <p className="eyebrow pt-3 opacity-60">This page checks for updates every 5 seconds</p>}
                </section>
              )}
            </>
          )}
        </div>
      </main>
      <div className="relative">
        <PosterFooter />
      </div>
    </div>
  );
}

export default function PlaceStatusPage() {
  return (
    <Suspense fallback={<div className="poster-page fixed inset-0" />}>
      <PlacePage />
    </Suspense>
  );
}
