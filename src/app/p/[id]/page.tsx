"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AtlasShell, StatusNotice } from "@/components/AtlasShell";
import SplatViewer from "@/components/SplatViewer";
import PointCloudViewer from "@/components/PointCloudViewer";

type Place = {
  id: string;
  name: string;
  status: "awaiting_upload" | "awaiting_images" | "uploaded" | "processing" | "ready" | "failed";
  source_type?: "ply" | "images" | "video";
  failure_hint?: string;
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
  const [viewer, setViewer] = useState<{ url: string; downloadUrl?: string; kind: "splat" | "pointcloud" | "mesh"; orientation_euler_deg: [number, number, number] } | null>(null);

  const [viewerError, setViewerError] = useState("");
  const [viewerAttempt, setViewerAttempt] = useState(0);

  const loadPlace = useCallback(async () => {
    try {
      const response = await fetch(`/api/places/${id}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load this place.");
      setPlace(data);
      if (data.status !== "ready") setViewer(null);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this place.");
    }
  }, [id]);

  useEffect(() => {
    if (place?.status !== "ready" || viewer) return;
    const controller = new AbortController();
    fetch(`/api/places/${id}/viewer`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load the 3D viewer.");
        if (!controller.signal.aborted) setViewer(data);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setViewerError(reason instanceof Error ? reason.message : "Could not load the 3D viewer.");
      });
    return () => controller.abort();
  }, [id, place?.status, viewer, viewerAttempt]);

  useEffect(() => {
    void loadPlace();
    const timer = window.setInterval(() => void loadPlace(), 5000);
    return () => window.clearInterval(timer);
  }, [loadPlace]);

  const currentIndex = stages.findIndex((stage) => stage.key === place?.status);
  const reconstruction = place?.source_type === "images" || place?.source_type === "video";
  const uploadPage = reconstruction ? "/reconstruct" : "/scan";

  return (
    <AtlasShell eyebrow="Your place">
      <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
        <Link href="/" className="text-sm font-bold text-[#1f5c4d]">← Back home</Link>
        {error && <div className="mt-8"><StatusNotice>{error}</StatusNotice><button onClick={() => void loadPlace()} className="mt-4 text-sm font-bold text-[#1f5c4d] underline">Try again</button></div>}
        {!error && !place && <div className="mt-12 animate-pulse rounded-3xl bg-[#e6f0eb] p-8 text-[#5f7167]">Loading your scan…</div>}
        {place && (
          <>
            <p className="mt-10 text-sm font-bold uppercase tracking-[0.18em] text-[#c47a3a]">{reconstruction ? "Reconstruction status" : "Scan status"}</p>
            <h1 className="mt-3 text-4xl font-bold tracking-tight text-[#18382d]">{place.name}</h1>
            {place.status === "failed" ? (
              <div className="mt-8"><StatusNotice>{place.failure_hint ?? "The 3D scene could not be prepared. Please start a new upload or ask the project admin for help."}</StatusNotice><Link href={uploadPage} className="mt-5 inline-block rounded-xl bg-[#1f5c4d] px-5 py-3 text-sm font-bold text-white">Try another upload</Link></div>
            ) : ["awaiting_upload", "awaiting_images"].includes(place.status) ? (
              <div className="mt-8"><StatusNotice tone="info">This upload is waiting for its files.</StatusNotice><Link href={uploadPage} className="mt-5 inline-block rounded-xl bg-[#1f5c4d] px-5 py-3 text-sm font-bold text-white">Back to upload</Link></div>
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
                  <div className="mt-8">
                    <p className="mb-3 font-bold text-[#1f5c4d]">Ready to explore</p>
                    {viewer?.downloadUrl && <a href={viewer.downloadUrl} className="mb-3 inline-block text-sm font-bold text-[#1f5c4d] underline">Download GLB model</a>}
                    {viewerError && <div className="mb-4"><StatusNotice>{viewerError}</StatusNotice><button className="mt-2 underline" onClick={() => { setViewerError(""); setViewerAttempt((attempt) => attempt + 1); }}>Retry viewer</button></div>}
                    <div className="h-[min(70vh,600px)] min-h-[360px] overflow-hidden rounded-2xl">
                      {viewer ? viewer.kind === "pointcloud" ? <PointCloudViewer url={viewer.url} /> : <SplatViewer url={viewer.url} kind={viewer.kind} orientation_euler_deg={viewer.orientation_euler_deg} /> : <div className="grid h-full place-items-center bg-slate-900 text-white">Loading 3D viewer…</div>}
                    </div>
                  </div>
                ) : <p className="mt-8 border-t border-[#edf1ed] pt-5 text-sm text-[#6d7f73]">This page checks for updates every 5 seconds.</p>}
              </section>
            )}
          </>
        )}
      </main>
    </AtlasShell>
  );
}
