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
import StoryExperience from "@/components/StoryExperience";
import { adminFetch, AdminRequestError, getAdminToken } from "@/lib/adminClient";
import type { NarrationWithAudio, PlacePackage } from "@/lib/content";
import type { Hotspot, Narration, Source } from "@/lib/narration";
import type { PlaceMeta } from "@/lib/places";
import { storyStatus, visibleStories, type Story, type StoryControls } from "@/lib/stories";

const SplatViewer = dynamic(() => import("@/components/SplatViewer"), { ssr: false });
const ReconstructionViewer = dynamic(() => import("@/components/ReconstructionViewer"), { ssr: false });
const PanoramaViewer = dynamic(() => import("@/components/PanoramaViewer"), { ssr: false });

const TABS = ["Orientation", "Hotspots", "Sources", "Narration"] as const;
const STORY_PREFIX = "story:";

type GeneratedViewer = {
  url: string;
  kind: "mesh" | "panorama" | "pointcloud" | "splat";
  initial_yaw?: number;
  orientation_euler_deg?: [number, number, number];
};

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
  // Hotspots added on the view: visitor requests (pending until approved) and the admin's own.
  const [stories, setStories] = useState<Story[] | null>(null);
  const [storyError, setStoryError] = useState("");
  const [selectedStory, setSelectedStory] = useState<string | null>(null);
  const [generated, setGenerated] = useState<GeneratedViewer | null>(null);
  const [generatedError, setGeneratedError] = useState("");
  const [narrationHotspot, setNarrationHotspot] = useState<string | undefined>(undefined);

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

  const loadStories = useCallback(async () => {
    setStoryError("");
    try {
      setStories(await adminFetch<Story[]>(`/api/places/${id}/stories?review=1`));
    } catch (reason) {
      setStories([]);
      setStoryError(reason instanceof Error ? reason.message : "Could not load the hotspot requests.");
    }
  }, [id]);

  useEffect(() => {
    if (!getAdminToken()) setError("Please log in on the admin page first.");
    else void load();
  }, [load]);

  const ready = meta?.status === "ready" || Boolean(meta?.pending_refinement);
  useEffect(() => {
    if (ready) void loadStories();
  }, [ready, loadStories]);

  const generatedPlace = meta?.status === "ready" && !pkg && (meta.source_type === "images" || meta.source_type === "video");

  // Video / photo places: load the generated mesh or 360° view to show and add hotspots on.
  useEffect(() => {
    if (!generatedPlace) return;
    const controller = new AbortController();
    fetch(`/api/places/${id}/viewer`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load the generated view.");
        setGenerated(data);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setGeneratedError(reason instanceof Error ? reason.message : "Could not load the generated view.");
      });
    return () => controller.abort();
  }, [id, generatedPlace]);

  const handlePivot = useCallback((fn: () => [number, number, number]) => setGetPivot(() => fn), []);

  const selectStory = useCallback((storyId: string) => {
    setSelectedStory(storyId);
    setTab("Hotspots");
  }, []);

  const addStory = useCallback((story: Story) => {
    setStories((current) => [...(current ?? []).filter((item) => item.id !== story.id), story]);
    setSelectedStory(story.id);
  }, []);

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

  const pins = visibleStories(stories ?? []);
  const pendingCount = (stories ?? []).filter((story) => storyStatus(story) === "pending").length;
  const storyControls = (controls?: StoryControls): StoryControls => ({
    pins,
    placing: controls?.placing ?? false,
    onPlace: controls?.onPlace ?? (() => undefined),
    onOpen: selectStory,
    focus: selectedStory,
  });

  const requests = (
    <>
      {storyError && <StatusNotice>{storyError}</StatusNotice>}
      <StoryReview placeId={id} stories={stories} onChange={setStories} selectedId={selectedStory} onSelect={selectStory} />
    </>
  );

  return (
    <main className="flex min-h-dvh flex-col bg-[#f7f8f5] text-[#17211b] lg:h-dvh lg:flex-row">
      <div className="relative h-[55vh] shrink-0 lg:h-full lg:flex-1">
        {pkg ? (
          <StoryExperience key={id + ":splat"} id={id} view="splat" layout="overlay" hidePinList admin onAdded={addStory}>
            {(controls) => (
          <SplatViewer
            rungs={pkg.manifest.rungs.map((rung) => ({ ...rung, url: rung.url ?? "" }))}
            mode={`r${Math.min(1, pkg.manifest.rungs.length - 1)}`}
            orientation_euler_deg={orientation}
            hotspots={[
              ...hotspots,
              ...pins.map((pin) => ({
                id: STORY_PREFIX + pin.id,
                label: pin.title + (storyStatus(pin) === "approved" ? "" : " · request"),
                position: pin.position,
              })),
            ]}
            activeHotspotId={selectedStory ? STORY_PREFIX + selectedStory : null}
            onHotspotClick={(hotspotId) => {
              if (hotspotId.startsWith(STORY_PREFIX)) selectStory(hotspotId.slice(STORY_PREFIX.length));
            }}
            author
            onPin={controls.placing ? controls.onPlace : undefined}
            onPivotReady={handlePivot}
            metricsLabel={`admin:${id}`}
            startView={pkg.manifest.view}
          />
            )}
          </StoryExperience>
        ) : generatedPlace && (generated?.kind === "panorama" || generated?.kind === "mesh") ? (
          <StoryExperience key={id + generated.kind} id={id} view={generated.kind} layout="overlay" hidePinList admin onAdded={addStory}>
            {(controls) =>
              generated.kind === "panorama" ? (
                <PanoramaViewer url={generated.url} initialYaw={generated.initial_yaw} stories={storyControls(controls)} />
              ) : (
                <ReconstructionViewer url={generated.url} kind="mesh" orientation_euler_deg={generated.orientation_euler_deg} stories={storyControls(controls)} />
              )
            }
          </StoryExperience>
        ) : generatedPlace ? (
          <div className="grid h-full place-items-center gap-3 bg-slate-900 p-6 text-center text-white">
            <p>{generatedError || (generated ? "Hotspots cannot be added to this kind of result." : "Loading the generated view…")}</p>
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
        {pkg ? (
          <>
            <div className="mt-5 flex flex-wrap gap-2">
              {TABS.map((name) => (
                <button
                  key={name}
                  onClick={() => setTab(name)}
                  className={`min-h-10 rounded-full px-4 text-sm font-bold ${tab === name ? "bg-[#1f5c4d] text-white" : "bg-[#edf2ee] text-[#375247]"}`}
                >
                  {name}
                  {name === "Hotspots" && pendingCount > 0 && (
                    <span className="ml-2 rounded-full bg-[#c99a2e] px-2 py-0.5 text-xs text-white">{pendingCount} to review</span>
                  )}
                </button>
              ))}
            </div>
            <div className="mt-5">
              {tab === "Orientation" && <OrientationEditor placeId={id} orientation={orientation} onChange={setOrientation} />}
              {tab === "Hotspots" && (
                <HotspotEditor
                  placeId={id}
                  hotspots={hotspots}
                  onChange={setHotspots}
                  getPivot={getPivot}
                  llmEnabled={llmEnabled}
                  requests={ready ? requests : undefined}
                  narrationStatus={(hotspotId) => {
                    const found = narrations.find((item) => item.hotspot_id === hotspotId && item.language === "en");
                    return found ? (found.status === "approved" ? "approved" : "draft") : null;
                  }}
                  onWriteNarration={(hotspotId) => {
                    setNarrationHotspot(hotspotId);
                    setTab("Narration");
                  }}
                />
              )}
              {tab === "Sources" && <SourcesEditor placeId={id} sources={sources} onChange={setSources} />}
              {tab === "Narration" && (
                <NarrationEditor key={narrationHotspot ?? "first"} initialHotspotId={narrationHotspot} placeId={id} hotspots={hotspots} sources={sources} narrations={narrations} llmEnabled={llmEnabled} onSourcesChange={setSources} onSaved={handleNarrationSaved} />
              )}
            </div>
          </>
        ) : (
          generatedPlace && (
            <section className="mt-6 space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                Hotspots
                {pendingCount > 0 && <span className="rounded-full bg-[#c99a2e] px-2 py-0.5 text-xs text-white">{pendingCount} to review</span>}
              </h2>
              <p className="text-sm text-[#5f7167]">
                Press <strong>Add a hotspot</strong> on the view, tap the spot, and write its narration (Gemini can suggest
                spots and draft it). Yours are approved straight away. Visitors&apos; hotspots arrive here as requests and
                show as Unverified until you approve them. Each one is marked on the view.
              </p>
              {requests}
            </section>
          )
        )}
      </aside>
    </main>
  );
}
