"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Photo } from "@/components/poster/Photo";
import { PosterFooter } from "@/components/poster/PosterFooter";
import { PosterNav } from "@/components/poster/PosterNav";
import { PHOTOS } from "@/components/poster/photos";
import ReconstructionViewer from "@/components/ReconstructionViewer";
import RefineModel from "@/components/RefineModel";
import PanoramaViewer from "@/components/PanoramaViewer";
import type { ReconstructionSide } from "@/lib/refinements";
import PointCloudViewer from "@/components/PointCloudViewer";

type Place = {
  id: string;
  name: string;
  status: "awaiting_upload" | "awaiting_images" | "uploaded" | "processing" | "ready" | "failed";
  capture_mode?: "inside";
  source_type?: "ply" | "images" | "video";
  failure_hint?: string;
  ready_at?: string;
  pending_side?: ReconstructionSide;
  rebuilding?: boolean;
  refinements?: { side: ReconstructionSide; count: number }[];
  refinement_error?: string;
  orientation_euler_deg?: [number, number, number];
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
  const [viewer, setViewer] = useState<{ sceneId: string; revision?: string; url: string; downloadUrl?: string; horizontal_coverage?: number; initial_yaw?: number; quality?: "dense" | "sparse" | "silhouette"; kind: "splat" | "pointcloud" | "mesh" | "panorama"; orientation_euler_deg: [number, number, number] } | null>(null);

  const currentViewer = viewer?.sceneId === id ? viewer : null;
  const [side, setSide] = useState<ReconstructionSide | null>(null);
  const [viewerError, setViewerError] = useState("");
  const [viewerAttempt, setViewerAttempt] = useState(0);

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

  const placeId = place?.id;
  const status = place?.status;
  const pendingUpdate = Boolean(place?.pending_side || place?.rebuilding);
  const revision = place?.ready_at;

  useEffect(() => {
    if (placeId !== id || (status !== "ready" && !pendingUpdate)) return;
    if (currentViewer && currentViewer.revision === revision) return;
    const controller = new AbortController();
    fetch(`/api/places/${id}/viewer`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load the 3D viewer.");
        if (!controller.signal.aborted) {
          setViewer({ ...data, revision, sceneId: id });
          setViewerError("");
        }
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setViewerError(reason instanceof Error ? reason.message : "Could not load the 3D viewer.");
      });
    return () => controller.abort();
  }, [id, placeId, status, pendingUpdate, revision, currentViewer, viewerAttempt]);

  useEffect(() => {
    void loadPlace();
    const timer = window.setInterval(() => void loadPlace(), 5000);
    return () => window.clearInterval(timer);
  }, [loadPlace]);

  const currentIndex = stages.findIndex((stage) => stage.key === place?.status);
  const reconstruction = place?.source_type === "images" || place?.source_type === "video";
  const insideMode = place?.capture_mode === "inside";
  const uploadPage = reconstruction ? "/reconstruct" : "/scan";

  const showResult = status === "ready" || pendingUpdate;
  const needsPanorama = insideMode && currentViewer && currentViewer.kind !== "panorama";
  const notice = "rounded-xl border border-cream/20 bg-night/80 px-4 py-3 text-sm leading-relaxed text-cream";

  return (
    <div className="poster-page min-h-dvh">
      <div className="relative isolate">
        <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[34rem] overflow-hidden" aria-hidden>
          <Photo photo={PHOTOS["gopuram-tank-illustration"]} position="50% 38%" priority />
          <div className="absolute inset-0 bg-gradient-to-b from-night/55 via-night/80 to-night" />
          <div className="grain" />
        </div>
        <PosterNav />
        <main className="mx-auto min-h-[80dvh] max-w-5xl px-5 pb-16 pt-28 sm:px-8 lg:pt-32">
          {error && <div role="alert" className={notice}>{error}<button className="ml-3 font-semibold text-gold-pale underline" onClick={() => void loadPlace()}>Try again</button></div>}
          {!error && !place && <p role="status" className={notice}>Loading your result...</p>}
          {place && <>
            <p className="eyebrow text-gold-soft">{insideMode ? "Inside view" : "3D model"}</p>
            <h1 className="poster-title mt-3 text-[clamp(2.2rem,8vw,5rem)] leading-none text-gold-pale [overflow-wrap:anywhere]">{place.name}</h1>

            {place.status === "failed" ? (
              <div className="mt-6">
                <p role="alert" className={notice}>{place.failure_hint ?? "The 3D scene could not be prepared. Please start a new upload or ask the project admin for help."}</p>
                <Link href={uploadPage} className="btn-gold mt-4">Try another upload</Link>
              </div>
            ) : ["awaiting_upload", "awaiting_images"].includes(place.status) ? (
              <div className="mt-6">
                <p className={notice}>This upload is waiting for its files.</p>
                <Link href={uploadPage} className="btn-gold mt-4">Back to upload</Link>
              </div>
            ) : <>
              {status !== "ready" && (
                <section className="mt-7 rounded-2xl border border-cream/20 bg-night/80 p-4 text-cream sm:p-6" aria-label="Reconstruction progress">
                  <ol className="grid grid-cols-3 gap-3">
                    {stages.map((stage, index) => (
                      <li key={stage.key} aria-current={index === currentIndex ? "step" : undefined} className={index <= currentIndex ? "text-gold-pale" : "text-cream/65"}>
                        <div className={index <= currentIndex ? "mb-2 h-1 rounded-full bg-gold-soft" : "mb-2 h-1 rounded-full bg-cream/20"} />
                        <span className="text-xs font-semibold sm:text-sm">{stage.label}</span>
                      </li>
                    ))}
                  </ol>
                  <p role="status" className="mt-4 text-sm text-cream/85">
                    {pendingUpdate
                      ? place.pending_side ? "Updating the " + place.pending_side.toLowerCase() + " side." : "Rebuilding from the original capture."
                      : insideMode && status === "uploaded" ? "Waiting for the panorama worker." : stages[currentIndex]?.copy}
                  </p>
                  <p className="mt-1 text-sm text-cream/70">{showResult && !needsPanorama ? "You can explore the current result while the update is processing." : "This page updates automatically. Processing can take several minutes."}</p>
                </section>
              )}

              {showResult && (
                <section className="mt-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="poster-title text-2xl text-gold-pale sm:text-3xl">{insideMode ? "Explore the panorama" : "Explore the model"}</h2>
                    {!insideMode && currentViewer?.downloadUrl && <a href={currentViewer.downloadUrl} className="btn-ghost">Download GLB model</a>}
                  </div>
                  {place.refinement_error && <p role="alert" className={notice}>{place.refinement_error}</p>}
                  {currentViewer?.kind === "panorama" && <p className="text-sm leading-relaxed text-cream/85">Drag or use the arrow keys to look around from the filming spot. {(currentViewer.horizontal_coverage ?? 360) < 355 ? "Some directions are missing because they could not be stitched from the video." : "The ceiling or floor may be missing if they were out of frame."}</p>}
                  {!insideMode && currentViewer?.quality === "sparse" && <p className="text-sm text-cream/85">Only part of the surface could be recovered. Add sharper, overlapping photos of the sides that need more detail.</p>}
                  {currentViewer?.quality === "silhouette" && <p className="text-sm text-cream/85">The visible outlines guide this model. Fine folds and hidden surfaces may be approximate.</p>}
                  {viewerError && <div role="alert" className={notice}>{viewerError}<button className="ml-3 font-semibold text-gold-pale underline" onClick={() => { setViewerError(""); setViewerAttempt((attempt) => attempt + 1); }}>Retry viewer</button></div>}
                  {needsPanorama ? (
                    <p className={notice}>{pendingUpdate ? "Preparing the panorama from the original video." : "This upload was processed as a 3D mesh. Rebuild it from the original video to generate the panorama."}</p>
                  ) : (
                    <div className="h-[min(64vh,620px)] min-h-[340px] overflow-hidden rounded-2xl border border-cream/20 shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
                      {currentViewer ? currentViewer.kind === "panorama" ? <PanoramaViewer url={currentViewer.url} initialYaw={currentViewer.initial_yaw} /> : currentViewer.kind === "pointcloud" ? <PointCloudViewer url={currentViewer.url} /> : <ReconstructionViewer url={currentViewer.url} kind={currentViewer.kind} viewSide={side} orientation_euler_deg={currentViewer.orientation_euler_deg} /> : <div className="grid h-full place-items-center bg-night text-cream">Loading viewer...</div>}
                    </div>
                  )}
                  {reconstruction && place.status === "ready" && currentViewer && (!insideMode || currentViewer.kind !== "panorama") && <RefineModel id={id} side={side} onSide={setSide} previous={place.refinements ?? []} onQueued={loadPlace} rebuildOnly={insideMode} canConvertToPanorama={place.source_type === "video" && !insideMode} />}
                </section>
              )}
            </>}
          </>}
        </main>
      </div>
      <PosterFooter />
    </div>
  );
}
