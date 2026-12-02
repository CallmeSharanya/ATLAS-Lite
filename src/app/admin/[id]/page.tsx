"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { StatusNotice } from "@/components/AtlasShell";
import {
  HotspotEditor,
  NarrationEditor,
  OrientationEditor,
  SourcesEditor,
} from "@/components/admin/Editors";
import { StoryReview } from "@/components/admin/StoryReview";
import { adminFetch, AdminRequestError, getAdminToken } from "@/lib/adminClient";
import type { NarrationWithAudio, PlacePackage } from "@/lib/content";
import type { Hotspot, Narration, Source } from "@/lib/narration";
import type { PlaceMeta } from "@/lib/places";

const SplatViewer = dynamic(() => import("@/components/SplatViewer"), { ssr: false });

const TABS = ["Orientation", "Hotspots", "Sources", "Narration"] as const;

export default function AdminPlacePage() {
  const { id } = useParams<{ id: string }>();
  const [meta, setMeta] = useState<PlaceMeta | null>(null);
  const [pkg, setPkg] = useState<PlacePackage | null>(null);
  const [orientation, setOrientation] = useState<[number, number, number]>([0, 0, 0]);
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [narrations, setNarrations] = useState<NarrationWithAudio[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Orientation");
  const [getPivot, setGetPivot] = useState<(() => [number, number, number]) | null>(null);
  const [error, setError] = useState("");
  const [llmEnabled, setLlmEnabled] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await adminFetch<{ meta: PlaceMeta; package: PlacePackage | null; llm: boolean }>(`/api/places/${id}/admin`);
      setLlmEnabled(Boolean(data.llm));
      setMeta(data.meta);
      setPkg(data.package);
      setOrientation(data.meta.orientation_euler_deg ?? [0, 0, 0]);
      setHotspots(data.package?.hotspots ?? []);
      setSources(data.package?.sources ?? []);
      setNarrations(data.package?.narrations ?? []);
    } catch (reason) {
      if (reason instanceof AdminRequestError && reason.status === 401) {
        setError("Please log in on the admin page first.");
      } else {
        setError(reason instanceof Error ? reason.message : "Could not load this place.");
      }
    }
  }, [id]);

  useEffect(() => {
    if (!getAdminToken()) setError("Please log in on the admin page first.");
    else void load();
  }, [load]);

  const handlePivot = useCallback((fn: () => [number, number, number]) => setGetPivot(() => fn), []);

  function handleNarrationSaved(saved: Narration) {
    setNarrations((current) => [
      ...current.filter((item) => !(item.hotspot_id === saved.hotspot_id && item.language === saved.language)),
      saved,
    ]);
  }

  if (error || !meta) {
    return (
      <main className="mx-auto max-w-xl px-5 py-10">
        <Link href="/admin" className="text-sm font-bold text-[#1f5c4d]">← Admin</Link>
        <div className="mt-6">{error ? <StatusNotice>{error}</StatusNotice> : <p className="text-[#5f7167]">Loading…</p>}</div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col bg-[#f7f8f5] text-[#17211b] lg:h-dvh lg:flex-row">
      <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
        {pkg ? (
          <SplatViewer
            rungs={pkg.manifest.rungs.map((rung) => ({ ...rung, url: rung.url ?? "" }))}
            mode={`r${Math.min(1, pkg.manifest.rungs.length - 1)}`}
            orientation_euler_deg={orientation}
            hotspots={hotspots}
            author
            onPivotReady={handlePivot}
            metricsLabel={`admin:${id}`}
            startView={pkg.manifest.view}
          />
        ) : meta.status === "ready" && (meta.source_type === "images" || meta.source_type === "video") ? (
          <div className="grid h-full place-items-center bg-slate-900 p-6 text-center text-white">
            <Link href={`/p/${id}`} className="rounded-xl border border-cream/40 px-4 py-3 font-semibold">Open generated result</Link>
          </div>
        ) : (
          <div className="grid h-full place-items-center bg-slate-900 p-6 text-center text-white">
            This place is {meta.status}. The editor needs a ready place.
          </div>
        )}
      </div>
      <aside className="w-full overflow-y-auto border-l border-[#dce4dc] p-5 lg:w-[30rem]">
        <Link href="/admin" className="text-sm font-bold text-[#1f5c4d]">← Admin</Link>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">{meta.name}</h1>
        <p className="font-mono text-xs text-[#8a9b90]">{meta.id} · {meta.status}</p>
        {pkg && (
          <>
            <div className="mt-5 flex flex-wrap gap-2">
              {TABS.map((name) => (
                <button
                  key={name}
                  onClick={() => setTab(name)}
                  className={`min-h-10 rounded-full px-4 text-sm font-bold ${tab === name ? "bg-[#1f5c4d] text-white" : "bg-[#edf2ee] text-[#375247]"}`}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="mt-5">
              {tab === "Orientation" && <OrientationEditor placeId={id} orientation={orientation} onChange={setOrientation} />}
              {tab === "Hotspots" && <HotspotEditor placeId={id} hotspots={hotspots} onChange={setHotspots} getPivot={getPivot} llmEnabled={llmEnabled} />}
              {tab === "Sources" && <SourcesEditor placeId={id} sources={sources} onChange={setSources} />}
              {tab === "Narration" && (
                <NarrationEditor placeId={id} hotspots={hotspots} sources={sources} narrations={narrations} llmEnabled={llmEnabled} onSourcesChange={setSources} onSaved={handleNarrationSaved} />
              )}
            </div>
          </>
        )}
        {(meta.status === "ready" || meta.pending_refinement) && <StoryReview placeId={id} />}
      </aside>
    </main>
  );
}
