"use client";

import { useEffect, useRef, useState } from "react";
import type { Hotspot } from "@/lib/narration";

const ZERO_ORIENTATION: [number, number, number] = [0, 0, 0];
const METRICS_STORAGE_KEY = "atlasMetrics";

/** One quality level from the manifest (url is a presigned link). */
export type ViewerRung = {
  id: string;
  url: string;
  bytes?: number;
  min_device_memory_gb?: number;
};

/** "adaptive" (default), "r3only" (largest rung only) or "rN" (one rung, for tests). */
export type ViewerMode = string;

/** Point to look at and how far around it to show (from the worker's manifest). */
export type StartView = { target: [number, number, number]; radius: number };

export type ViewerMetrics = {
  label: string;
  mode: ViewerMode;
  budgetSec: number;
  firstFrameMs: number;
  fullQualityMs: number;
  bandwidthMbps: number;
  /** Rung shown first, and the rung finally shown (same when there was no upgrade). */
  firstRung: string;
  finalRung: string;
  deviceGB: number;
  at: string;
};

export type SplatViewerProps = {
  /** A single .sog file (used by /demo). Ignored when rungs are given. */
  url?: string;
  /** Quality ladder, smallest first. */
  rungs?: ViewerRung[];
  mode?: ViewerMode;
  /** Download time budget for the upgrade, in seconds (SPEC: 8). */
  budgetSec?: number;
  /** Show the metrics overlay. */
  debug?: boolean;
  /** Rotation applied to the splat entity, in degrees. */
  orientation_euler_deg?: [number, number, number];
  hotspots?: Hotspot[];
  activeHotspotId?: string | null;
  onHotspotClick?: (id: string) => void;
  /** Author mode: crosshair at the centre and access to the orbit pivot. */
  author?: boolean;
  /** Receives a function that returns the current orbit pivot in world space. */
  onPivotReady?: (getPivot: () => [number, number, number]) => void;
  /**
   * With author mode: the crosshair can be dragged (or the scene tapped) onto
   * a spot, and a "Pin here" button gives the 3D point of the scan under it.
   */
  onPin?: (point: [number, number, number]) => void;
  /** Called when the first rung cannot be loaded (for example an expired link). */
  onLoadError?: (message: string) => void;
  /** Called once per load with the metrics (the place page reports downloaded rungs). */
  onMetrics?: (metrics: ViewerMetrics) => void;
  /** Called once the first quality level is on screen (used to lift the intro poster). */
  onFirstFrame?: () => void;
  /** Saved with the metrics, for example the place id. */
  metricsLabel?: string;
  /** Where to look first, in the splat's own coordinates (from the manifest). */
  startView?: StartView;
  className?: string;
};

type LoadedRung = {
  asset: import("playcanvas").Asset;
  objectUrl: string | null;
  bytes: number;
  seconds: number;
};

function fileNameFromUrl(url: string, fallback: string): string {
  try {
    const path = new URL(url, window.location.href).pathname;
    const name = path.split("/").filter(Boolean).pop();
    return name && name.endsWith(".sog") ? name : fallback;
  } catch {
    return fallback;
  }
}

function waitFrames(count: number): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number) => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(count);
  });
}

function saveMetrics(metrics: ViewerMetrics): void {
  (window as unknown as { __metrics?: ViewerMetrics }).__metrics = metrics;
  console.log("METRICS", JSON.stringify(metrics));
  try {
    const saved = JSON.parse(localStorage.getItem(METRICS_STORAGE_KEY) || "[]") as ViewerMetrics[];
    localStorage.setItem(METRICS_STORAGE_KEY, JSON.stringify([...saved, metrics].slice(-20)));
  } catch {
    // Storage can be unavailable (private mode); the console line is still there.
  }
}

/** Pick the starting rung index for a mode. */
function startIndex(rungs: ViewerRung[], mode: ViewerMode): number {
  if (mode === "r3only") return rungs.length - 1;
  const match = /^r(\d+)$/.exec(mode);
  if (match) {
    const byId = rungs.findIndex((rung) => rung.id === mode);
    if (byId >= 0) return byId;
    return Math.min(Number(match[1]), rungs.length - 1);
  }
  return 0;
}

/**
 * Client-only PlayCanvas viewer for Gaussian splats.
 *
 * Adaptive mode (SPEC section 7): download rung 0 and show it, estimate the
 * bandwidth from that download, then upgrade to the largest rung that fits
 * the time budget and the device memory.
 */
export default function SplatViewer({
  url,
  rungs,
  mode = "adaptive",
  budgetSec = 8,
  debug = false,
  orientation_euler_deg = ZERO_ORIENTATION,
  hotspots = [],
  activeHotspotId = null,
  onHotspotClick,
  author = false,
  onPivotReady,
  onPin,
  onLoadError,
  onMetrics,
  onFirstFrame,
  metricsLabel = "",
  startView,
  className,
}: SplatViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hotspotRefs = useRef(new Map<string, HTMLButtonElement>());
  const hotspotsRef = useRef<Hotspot[]>(hotspots);
  const splatEntityRef = useRef<import("playcanvas").Entity | null>(null);
  const splatAssetRef = useRef<import("playcanvas").Asset | null>(null);
  const pickRef = useRef<((x: number, y: number) => [number, number, number] | null) | null>(null);
  const [cross, setCross] = useState<{ x: number; y: number } | null>(null);
  const draggingCross = useRef(false);
  const draggable = author && Boolean(onPin);
  const orientationRef = useRef(orientation_euler_deg);
  const startViewRef = useRef(startView);
  startViewRef.current = startView;
  const callbacksRef = useRef({ onPivotReady, onLoadError, onMetrics, onFirstFrame });

  const [status, setStatus] = useState("Loading 3D scene…");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<ViewerMetrics | null>(null);
  const [currentRung, setCurrentRung] = useState<string | null>(null);

  hotspotsRef.current = hotspots;
  callbacksRef.current = { onPivotReady, onLoadError, onMetrics, onFirstFrame };

  // The rung list as a stable key, so a new package (fresh links) reloads.
  const ladder: ViewerRung[] = rungs?.length ? rungs : url ? [{ id: "r0", url }] : [];
  const ladderKey = ladder.map((rung) => `${rung.id}|${rung.url}`).join(",");
  const ladderRef = useRef(ladder);
  ladderRef.current = ladder;

  // While pinning, a tap on the scene (not a drag) moves the crosshair there.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!draggable || !canvas) return;
    let start: [number, number] | null = null;
    const down = (event: PointerEvent) => {
      start = [event.clientX, event.clientY];
    };
    const up = (event: PointerEvent) => {
      if (!start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 6) return;
      const rect = canvas.getBoundingClientRect();
      setCross({ x: event.clientX - rect.left, y: event.clientY - rect.top });
      start = null;
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointerup", up);
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
    };
  }, [draggable]);

  useEffect(() => {
    if (!draggable) setCross(null);
  }, [draggable]);

  // Re-orient the current splat without reloading it.
  const [rotX, rotY, rotZ] = orientation_euler_deg;
  useEffect(() => {
    orientationRef.current = [rotX, rotY, rotZ];
    splatEntityRef.current?.setLocalEulerAngles(rotX, rotY, rotZ);
  }, [rotX, rotY, rotZ]);

  useEffect(() => {
    const ladderNow = ladderRef.current;
    if (!ladderNow.length) return;

    let disposed = false;
    let app: import("playcanvas").Application | null = null;
    const loaded: LoadedRung[] = [];
    let resizeObserver: ResizeObserver | null = null;

    async function start() {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      setStatus("Loading 3D scene…");
      setError(null);
      setNotice(null);
      setMetrics(null);
      setCurrentRung(null);

      try {
        // Load the engine and controls only in the browser.
        const pc = await import("playcanvas");
        const { CameraControls } = await import("playcanvas/scripts/esm/camera-controls.mjs");
        if (disposed) return;

        const viewerApp = new pc.Application(canvas, {
          mouse: new pc.Mouse(canvas),
          touch: new pc.TouchDevice(canvas),
          graphicsDeviceOptions: { antialias: false, alpha: false },
        });
        app = viewerApp;
        // Size the canvas to its container (not the window) so the viewer can
        // also sit inside the admin layout.
        viewerApp.setCanvasFillMode(pc.FILLMODE_NONE);
        viewerApp.setCanvasResolution(pc.RESOLUTION_AUTO);
        const fit = () => viewerApp.resizeCanvas(container.clientWidth, container.clientHeight);
        fit();
        resizeObserver = new ResizeObserver(fit);
        resizeObserver.observe(container);

        const camera = new pc.Entity("camera");
        camera.addComponent("camera", {
          clearColor: new pc.Color(0.05, 0.06, 0.08),
          farClip: 100000,
        });
        camera.setPosition(0, 0, 5);
        viewerApp.root.addChild(camera);
        viewerApp.start();

        // Find the scan's surface under a screen point (CSS pixels in the
        // viewer): project every splat centre, keep those within a few pixels
        // of the point, and take a near-front one (skipping stray floaters).
        const viewProjection = new pc.Mat4();
        const pickPoint = new pc.Vec3();
        pickRef.current = (x, y) => {
          const entity = splatEntityRef.current;
          const resource = splatAssetRef.current?.resource as
            | { centers?: Float32Array | null; gsplatData?: { getCenters?: () => Float32Array } }
            | undefined;
          const lens = camera.camera;
          if (!entity || !resource || !lens) return null;
          const centers = resource.centers ?? resource.gsplatData?.getCenters?.() ?? null;
          if (!centers || centers.length < 3) return null;
          const width = canvas.clientWidth;
          const height = canvas.clientHeight;
          viewProjection.mul2(lens.projectionMatrix, lens.viewMatrix).mul(entity.getWorldTransform());
          const m = viewProjection.data;
          const radius = 14;
          const hits: number[] = [];
          const depths: number[] = [];
          for (let index = 0; index < centers.length; index += 3) {
            const px = centers[index], py = centers[index + 1], pz = centers[index + 2];
            const w = m[3] * px + m[7] * py + m[11] * pz + m[15];
            if (w <= 0) continue;
            const sx = ((m[0] * px + m[4] * py + m[8] * pz + m[12]) / w * 0.5 + 0.5) * width;
            if (Math.abs(sx - x) > radius) continue;
            const sy = (0.5 - (m[1] * px + m[5] * py + m[9] * pz + m[13]) / w * 0.5) * height;
            if (Math.abs(sy - y) > radius) continue;
            hits.push(index);
            depths.push(w);
          }
          if (hits.length === 0) return null;
          const order = depths.map((_, i) => i).sort((a, b) => depths[a] - depths[b]);
          const chosen = hits[order[Math.min(order.length - 1, Math.floor(order.length * 0.15))]];
          pickPoint.set(centers[chosen], centers[chosen + 1], centers[chosen + 2]);
          entity.getWorldTransform().transformPoint(pickPoint, pickPoint);
          return [pickPoint.x, pickPoint.y, pickPoint.z];
        };

        // Keep hotspot buttons over their 3D positions every frame.
        const world = new pc.Vec3();
        const screen = new pc.Vec3();
        const view = new pc.Vec3();
        viewerApp.on("update", () => {
          const cameraComponent = camera.camera;
          if (!cameraComponent) return;
          for (const hotspot of hotspotsRef.current) {
            const button = hotspotRefs.current.get(hotspot.id);
            if (!button) continue;
            world.set(hotspot.position[0], hotspot.position[1], hotspot.position[2]);
            // Behind the camera when the view-space z is zero or greater.
            cameraComponent.viewMatrix.transformPoint(world, view);
            if (view.z >= 0 || !splatEntityRef.current) {
              button.style.display = "none";
              continue;
            }
            cameraComponent.worldToScreen(world, screen);
            button.style.display = "";
            button.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, -50%)`;
          }
        });

        /** Download one rung, measure it, and load it as a gsplat asset. */
        async function loadRung(rung: ViewerRung, name: string): Promise<LoadedRung> {
          const filename = fileNameFromUrl(rung.url, `${rung.id}.sog`);
          const started = performance.now();
          let objectUrl: string | null = null;
          let bytes = rung.bytes ?? 0;
          let assetUrl = rung.url;
          try {
            // Fetch first so the download speed can be measured exactly.
            const response = await fetch(rung.url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            bytes = blob.size;
            objectUrl = URL.createObjectURL(blob);
            assetUrl = objectUrl;
          } catch (fetchError) {
            // Fall back to letting the engine download it (still timed below).
            if (fetchError instanceof Error && /^HTTP 4/.test(fetchError.message)) throw fetchError;
          }
          const downloaded = performance.now();

          const asset = new pc.Asset(name, "gsplat", { url: assetUrl, filename });
          await new Promise<void>((resolve, reject) => {
            asset.once("load", () => resolve());
            asset.once("error", (reason: unknown) =>
              reject(new Error(typeof reason === "string" ? reason : "Could not load the .sog file."))
            );
            viewerApp.assets.add(asset);
            viewerApp.assets.load(asset);
          });
          const seconds = ((objectUrl ? downloaded : performance.now()) - started) / 1000;
          const result = { asset, objectUrl, bytes, seconds: Math.max(seconds, 0.001) };
          loaded.push(result);
          return result;
        }

        function showRung(rungAsset: import("playcanvas").Asset): import("playcanvas").Entity {
          const entity = new pc.Entity("splat");
          entity.addComponent("gsplat", { asset: rungAsset });
          const [x, y, z] = orientationRef.current;
          entity.setLocalEulerAngles(x, y, z);
          viewerApp.root.addChild(entity);
          return entity;
        }

        const started = performance.now();
        const deviceGB =
          (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
        const firstIndex = startIndex(ladderNow, mode);
        const firstRung = ladderNow[firstIndex];

        let first: LoadedRung;
        try {
          first = await loadRung(firstRung, firstRung.id);
        } catch (loadError) {
          if (disposed) return;
          const message =
            loadError instanceof Error ? loadError.message : "Could not load the 3D scene.";
          setError(`${message} Check the link and the storage CORS settings.`);
          callbacksRef.current.onLoadError?.(message);
          return;
        }
        if (disposed) return;

        const firstEntity = showRung(first.asset);
        splatEntityRef.current = firstEntity;
        splatAssetRef.current = first.asset;
        setCurrentRung(firstRung.id);

        // Frame the splat. Prefer the worker's start view (the dense core of the
        // scan); real scans include far background, so the bounding box is a
        // poor fit. Fall back to the bounding box for packages without one.
        const resource = first.asset.resource as { aabb?: import("playcanvas").BoundingBox } | undefined;
        const aabb = resource?.aabb;
        let radius = 3;
        const center = new pc.Vec3(0, 0, 0);
        const startAt = startViewRef.current;
        if (startAt && startAt.radius > 0) {
          radius = startAt.radius;
          center.set(startAt.target[0], startAt.target[1], startAt.target[2]);
        } else if (aabb) {
          const r = aabb.halfExtents.length();
          if (Number.isFinite(r) && r > 0) radius = r;
          center.copy(aabb.center);
        }
        const worldCenter = new pc.Vec3();
        firstEntity.getWorldTransform().transformPoint(center, worldCenter);
        // The camera's field of view is vertical, so a tall phone screen sees less
        // sideways: step back by the aspect ratio to keep the subject in frame.
        const aspect = container.clientWidth / Math.max(1, container.clientHeight);
        const distance = radius * 2.6 * Math.max(1, 1 / Math.max(aspect, 0.3));
        camera.setPosition(worldCenter.x, worldCenter.y + radius * 0.15, worldCenter.z + distance);
        camera.lookAt(worldCenter);
        camera.addComponent("script");
        const controls = camera.script?.create(CameraControls, {
          properties: { focusPoint: worldCenter.clone(), enableFly: false, enablePan: true },
        }) as { focusPoint?: import("playcanvas").Vec3 } | null | undefined;

        callbacksRef.current.onPivotReady?.(() => {
          const point = controls?.focusPoint;
          return point ? [point.x, point.y, point.z] : [worldCenter.x, worldCenter.y, worldCenter.z];
        });

        await waitFrames(2);
        if (disposed) return;
        const firstFrameMs = performance.now() - started;
        callbacksRef.current.onFirstFrame?.();
        const bytesPerSec = first.bytes / first.seconds;

        // Choose the largest rung that fits the time budget and device memory.
        let chosen = firstIndex;
        if (mode === "adaptive") {
          ladderNow.forEach((rung, index) => {
            const bytes = rung.bytes ?? Infinity;
            if (bytes / bytesPerSec <= budgetSec && (rung.min_device_memory_gb ?? 0) <= deviceGB) {
              chosen = index;
            }
          });
        }

        let finalRung = firstRung.id;
        let fullQualityMs = firstFrameMs;
        if (chosen !== firstIndex) {
          setStatus(`Sharpening (${ladderNow[chosen].id})…`);
          try {
            const better = await loadRung(ladderNow[chosen], ladderNow[chosen].id);
            if (disposed) return;
            const betterEntity = showRung(better.asset);
            await waitFrames(2);
            if (disposed) return;
            // Swap only after the better rung is on screen, then free the old one.
            firstEntity.destroy();
            first.asset.unload();
            splatEntityRef.current = betterEntity;
            splatAssetRef.current = better.asset;
            finalRung = ladderNow[chosen].id;
            setCurrentRung(finalRung);
            fullQualityMs = performance.now() - started;
          } catch {
            if (disposed) return;
            setNotice("Could not load a sharper version. Showing the current one.");
          }
        }

        const result: ViewerMetrics = {
          label: metricsLabel,
          mode,
          budgetSec,
          firstFrameMs: Math.round(firstFrameMs),
          fullQualityMs: Math.round(fullQualityMs),
          bandwidthMbps: Number(((bytesPerSec * 8) / 1_000_000).toFixed(2)),
          firstRung: firstRung.id,
          finalRung,
          deviceGB,
          at: new Date().toISOString(),
        };
        saveMetrics(result);
        callbacksRef.current.onMetrics?.(result);
        setMetrics(result);
        setStatus("");
      } catch (startError) {
        if (disposed) return;
        setError(startError instanceof Error ? startError.message : String(startError));
      }
    }

    void start();

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      splatEntityRef.current = null;
      splatAssetRef.current = null;
      pickRef.current = null;
      try {
        for (const item of loaded) {
          item.asset.unload();
          if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
        }
        app?.destroy();
      } catch {
        // Ignore cleanup errors while the app is being destroyed.
      }
      app = null;
    };
  }, [ladderKey, mode, budgetSec, metricsLabel]);

  return (
    <div ref={containerRef} className={`relative h-full w-full overflow-hidden bg-slate-900 ${className ?? ""}`}>
      <canvas ref={canvasRef} className="block h-full w-full touch-none" />

      {/* Hotspot buttons, positioned every frame by the update loop above. */}
      <div className="pointer-events-none absolute inset-0">
        {hotspots.map((hotspot) => (
          <button
            key={hotspot.id}
            ref={(element) => {
              if (element) hotspotRefs.current.set(hotspot.id, element);
              else hotspotRefs.current.delete(hotspot.id);
            }}
            type="button"
            onClick={() => onHotspotClick?.(hotspot.id)}
            style={{ display: "none" }}
            className={`group pointer-events-auto absolute left-0 top-0 flex min-h-11 items-center gap-2.5 rounded-full py-2 pl-2 pr-4 text-[12px] font-semibold uppercase tracking-[0.14em] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md transition-colors duration-300 ${
              activeHotspotId === hotspot.id
                ? "bg-gold-soft text-night"
                : "bg-night/70 text-cream hover:bg-night/85"
            }`}
          >
            {/* glowing marker with a slow ring, like a lamp on the monument */}
            <span className="relative grid size-6 place-items-center" aria-hidden>
              <span className="hotspot-ring absolute inset-0 rounded-full bg-gold-soft/60" />
              <span className="relative size-3 rounded-full bg-gold-pale shadow-[0_0_12px_#f2d08b]" />
            </span>
            {hotspot.label}
          </button>
        ))}
      </div>

      {author && !draggable && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" aria-hidden>
          <div className="relative size-10">
            <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-white/90 shadow" />
            <div className="absolute left-0 top-1/2 h-0.5 w-full -translate-y-1/2 bg-white/90 shadow" />
          </div>
        </div>
      )}

      {draggable && (() => {
        const box = containerRef.current;
        const width = box?.clientWidth ?? 0;
        const height = box?.clientHeight ?? 0;
        const at = cross ?? { x: width / 2, y: height / 2 };
        const below = at.y < height - 120;
        const move = (event: { clientX: number; clientY: number }) => {
          const rect = box?.getBoundingClientRect();
          if (!rect) return;
          setCross({
            x: Math.min(Math.max(event.clientX - rect.left, 8), rect.width - 8),
            y: Math.min(Math.max(event.clientY - rect.top, 8), rect.height - 8),
          });
        };
        return (
          <>
            <div
              role="slider"
              aria-label="Crosshair: drag onto the spot to pin"
              aria-valuetext={`${Math.round(at.x)}, ${Math.round(at.y)}`}
              tabIndex={0}
              onPointerDown={(event) => {
                event.stopPropagation();
                draggingCross.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (draggingCross.current) move(event);
              }}
              onPointerUp={(event) => {
                draggingCross.current = false;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 20 : 5;
                const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
                if (!delta) return;
                event.preventDefault();
                setCross({ x: Math.min(Math.max(at.x + delta[0], 8), width - 8), y: Math.min(Math.max(at.y + delta[1], 8), height - 8) });
              }}
              className="absolute z-10 grid size-14 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full border-2 border-dashed border-white/70 bg-black/20 active:cursor-grabbing"
              style={{ left: at.x, top: at.y }}
            >
              <div className="pointer-events-none relative size-8" aria-hidden>
                <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-white shadow" />
                <div className="absolute left-0 top-1/2 h-0.5 w-full -translate-y-1/2 bg-white shadow" />
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const point = pickRef.current?.(at.x, at.y);
                if (point) {
                  setNotice(null);
                  onPin?.(point.map((value) => Number(value.toFixed(4))) as [number, number, number]);
                } else {
                  setNotice("No part of the scan under the crosshair. Drag it onto the scan.");
                }
              }}
              className="btn-gold absolute z-10 -translate-x-1/2 whitespace-nowrap shadow-lg"
              style={{ left: Math.min(Math.max(at.x, 70), width - 70), top: below ? at.y + 40 : at.y - 92 }}
            >
              Pin here
            </button>
          </>
        );
      })()}

      {(status || error || notice) && (
        <div className="pointer-events-none absolute left-3 top-3 max-w-[80%] rounded-lg bg-black/60 px-3 py-2 text-sm text-white shadow-lg">
          {error ? <span className="text-red-300">{error}</span> : notice ? <span>{notice}</span> : <span>{status}</span>}
        </div>
      )}

      {debug && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/70 px-3 py-2 font-mono text-xs leading-5 text-white">
          <div>mode: {mode} · budget: {budgetSec}s</div>
          <div>rung: {currentRung ?? "…"}</div>
          {metrics && (
            <>
              <div>first frame: {metrics.firstFrameMs} ms</div>
              <div>full quality: {metrics.fullQualityMs} ms</div>
              <div>bandwidth: {metrics.bandwidthMbps} Mbps</div>
              <div>device: {metrics.deviceGB} GB</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
