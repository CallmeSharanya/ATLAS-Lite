"use client";

import { storyStatus } from "@/lib/stories";
import { useEffect, useRef, useState } from "react";
import { createMeshPicker } from "./meshStoryPicker";
import type { StoryControls } from "@/lib/stories";
import type { ReconstructionSide } from "@/lib/refinements";

const sideDirections: Record<ReconstructionSide, [number, number, number]> = {
  Front: [0, 0, 1],
  Right: [1, 0, 0],
  Back: [0, 0, -1],
  Left: [-1, 0, 0],
  Top: [0, 1, 0.001],
  Bottom: [0, -1, 0.001],
};

const ZERO_ORIENTATION: [number, number, number] = [0, 0, 0];

export type SplatViewerProps = {
  /** Direct URL of a SOG scene or GLB mesh. */
  url: string;
  kind?: "splat" | "mesh";
  viewSide?: ReconstructionSide | null;
  /** Rotation applied to the splat entity, in degrees. */
  orientation_euler_deg?: [number, number, number];
  className?: string;
  stories?: StoryControls;
};

function fileNameFromUrl(url: string): string {
  try {
    const path = new URL(url, window.location.href).pathname;
    const name = path.split("/").filter(Boolean).pop();
    return name && name.endsWith(".sog") ? name : "scene.sog";
  } catch {
    return "scene.sog";
  }
}

/**
 * Client-only PlayCanvas viewer for a SOG scene or GLB mesh.
 * It fills its container, loads the asset, frames it with the camera and
 * enables orbit, pan and zoom with mouse and touch.
 */
export default function SplatViewer({
  url,
  kind = "splat",
  viewSide,
  orientation_euler_deg = ZERO_ORIENTATION,
  className,
  stories,
}: SplatViewerProps) {
  const storyRef = useRef(stories);
  storyRef.current = stories;
  const markers = useRef(new Map<string, HTMLButtonElement>());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectSide = useRef<((side: ReconstructionSide) => void) | null>(null);
  const facePin = useRef<((point: [number, number, number]) => void) | null>(null);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [rotX, rotY, rotZ] = orientation_euler_deg;

  useEffect(() => {
    if (viewSide && loadMs !== null) selectSide.current?.(viewSide);
  }, [viewSide, loadMs]);

  useEffect(() => {
    const pin = storyRef.current?.pins.find((item) => item.id === stories?.focus);
    if (pin && loadMs !== null) facePin.current?.(pin.position);
  }, [stories?.focus, loadMs]);

  useEffect(() => {
    let disposed = false;
    let app: import("playcanvas").Application | null = null;
    let asset: import("playcanvas").Asset | null = null;
    let cleanupPicking: (() => void) | undefined;
    let resizeObserver: ResizeObserver | null = null;

    async function start() {
      const canvas = canvasRef.current;
      if (!canvas) return;

      setLoading(true);
      setError(null);
      setLoadMs(null);

      try {
        // Load the engine and controls only in the browser.
        const pc = await import("playcanvas");
        const { CameraControls } = await import(
          "playcanvas/scripts/esm/camera-controls.mjs"
        );
        if (disposed) return;

        app = new pc.Application(canvas, {
          mouse: new pc.Mouse(canvas),
          touch: new pc.TouchDevice(canvas),
          graphicsDeviceOptions: { antialias: false, alpha: false },
        });
        app.setCanvasFillMode(pc.FILLMODE_NONE);
        app.setCanvasResolution(pc.RESOLUTION_AUTO);

        resizeObserver = new ResizeObserver(() => app?.setCanvasResolution(pc.RESOLUTION_AUTO));
        resizeObserver.observe(canvas);

        const camera = new pc.Entity("camera");
        camera.addComponent("camera", {
          clearColor: kind === "mesh" ? new pc.Color(0.75, 0.78, 0.77) : new pc.Color(0.05, 0.06, 0.08),
          farClip: 100000,
        });
        camera.setPosition(0, 0, 5);
        app.root.addChild(camera);
        app.start();

        const currentApp = app;
        const splatAsset = new pc.Asset("scene", kind === "mesh" ? "container" : "gsplat", {
          url,
          filename: kind === "mesh" ? "model.glb" : fileNameFromUrl(url),
        });
        asset = splatAsset;
        currentApp.assets.add(splatAsset);

        const started = performance.now();

        splatAsset.once("load", () => {
          if (disposed || !currentApp) return;

          const entity = kind === "mesh"
            ? (splatAsset.resource as import("playcanvas").ContainerResource).instantiateRenderEntity()
            : new pc.Entity("splat");
          if (kind === "splat") entity.addComponent("gsplat", { asset: splatAsset });
          entity.setLocalEulerAngles(rotX, rotY, rotZ);
          currentApp.root.addChild(entity);

          // Frame the splat using its bounding box so scans of any size are visible.
          const resource = splatAsset.resource as
            | { aabb?: import("playcanvas").BoundingBox }
            | undefined;
          let aabb = resource?.aabb;
          const instances: import("playcanvas").MeshInstance[] = [];
          if (kind === "mesh") {
            for (const render of entity.findComponents("render") as import("playcanvas").RenderComponent[]) {
              for (const instance of render.meshInstances) {
                instances.push(instance);
                if (aabb) aabb.add(instance.aabb);
                else aabb = instance.aabb.clone();
                if (instance.material instanceof pc.StandardMaterial) {
                  instance.material.cull = pc.CULLFACE_NONE;
                  instance.material.twoSidedLighting = true;
                  instance.material.useMetalness = true;
                  instance.material.metalness = 0;
                  instance.material.useSkybox = false;
                  instance.material.update();
                }
              }
            }
            currentApp.scene.ambientLight = new pc.Color(0.82, 0.82, 0.82);
            const light = new pc.Entity("light");
            light.addComponent("light", { type: "directional", intensity: 0.65 });
            light.setEulerAngles(45, 30, 0);
            camera.addChild(light);
          }
          let radius = 3;
          const center = new pc.Vec3(0, 0, 0);
          if (aabb) {
            const r = aabb.halfExtents.length();
            if (Number.isFinite(r) && r > 0) radius = r;
            center.copy(aabb.center);
          }

          const worldCenter = new pc.Vec3();
          if (kind === "mesh") worldCenter.copy(center);
          else entity.getWorldTransform().transformPoint(center, worldCenter);
          if (camera.camera && kind === "mesh") {
            camera.camera.nearClip = radius / 1000;
            camera.camera.farClip = radius * 100;
          }

          const distance = radius * 2.6;
          camera.setPosition(
            worldCenter.x,
            worldCenter.y + radius * 0.15,
            worldCenter.z + distance
          );
          camera.lookAt(worldCenter);

          camera.addComponent("script");
          const controls = camera.script?.create(CameraControls, {
            properties: {
              focusPoint: worldCenter.clone(),
              enableFly: false,
              enablePan: true,
            },
          });

          selectSide.current = (side) => {
            const position = new pc.Vec3(...sideDirections[side]).normalize().mulScalar(distance).add(worldCenter);
            controls?.reset(worldCenter, position);
          };
          // Look at the model from the side the pin is on, so the pin faces the camera.
          facePin.current = (point) => {
            const direction = new pc.Vec3(...point).sub(worldCenter);
            if (direction.length() < 1e-6) direction.set(0, 0, 1);
            direction.normalize();
            direction.y += 0.25;
            const position = direction.normalize().mulScalar(distance).add(worldCenter);
            controls?.reset(worldCenter, position);
          };
          if (kind === "mesh" && camera.camera) {
            const lens = camera.camera;
            let pick: ReturnType<typeof createMeshPicker> | undefined;
            let start: [number, number] | undefined;
            const down = (event: PointerEvent) => { start = [event.clientX, event.clientY]; };
            const up = (event: PointerEvent) => {
              const previous = start;
              start = undefined;
              if (!storyRef.current?.placing || !previous || Math.hypot(event.clientX - previous[0], event.clientY - previous[1]) > 5) return;
              const rect = canvas.getBoundingClientRect();
              const origin = camera.getPosition();
              const ray = lens.screenToWorld(event.clientX - rect.left, event.clientY - rect.top, lens.farClip).sub(origin).normalize();
              pick ??= createMeshPicker(pc, instances);
              const point = pick(origin, ray);
              if (point) storyRef.current.onPlace(point);
            };
            const position = new pc.Vec3();
            const screen = new pc.Vec3();
            const viewPoint = new pc.Vec3();
            const update = () => {
              for (const pin of storyRef.current?.pins ?? []) {
                const marker = markers.current.get(pin.id);
                if (!marker) continue;
                position.set(...pin.position);
                lens.worldToScreen(position, screen);
                lens.viewMatrix.transformPoint(position, viewPoint);
                const visible = viewPoint.z < 0 && screen.x >= 0 && screen.x <= canvas.clientWidth && screen.y >= 0 && screen.y <= canvas.clientHeight;
                marker.hidden = !visible;
                marker.style.left = screen.x + "px";
                marker.style.top = screen.y + "px";
              }
            };
            canvas.addEventListener("pointerdown", down);
            canvas.addEventListener("pointerup", up);
            currentApp.on("update", update);
            cleanupPicking = () => {
              canvas.removeEventListener("pointerdown", down);
              canvas.removeEventListener("pointerup", up);
              currentApp.off("update", update);
            };
          }
          setLoadMs(performance.now() - started);
          setLoading(false);
        });

        splatAsset.once("error", (err) => {
          if (disposed) return;
          setLoading(false);
          setError(
            typeof err === "string"
              ? err
              : "Could not load the 3D file."
          );
        });

        currentApp.assets.load(splatAsset);
      } catch (err) {
        if (disposed) return;
        setLoading(false);
        setError(err instanceof Error ? err.message : String(err));
      }
    }

    start();

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      cleanupPicking?.();
      selectSide.current = null;
      try {
        asset?.unload();
        if (asset && app) app.assets.remove(asset);
        app?.destroy();
      } catch {
        // Ignore cleanup errors while the app is being destroyed.
      }
      app = null;
      asset = null;
    };
  }, [url, kind, rotX, rotY, rotZ]);

  return (
    <div className={`relative h-full w-full overflow-hidden bg-slate-900 ${className ?? ""}`}>
      <canvas ref={canvasRef} className={`block h-full w-full touch-none ${stories?.placing ? "cursor-crosshair" : ""}`} />
      {stories?.pins.map((pin) => <button key={pin.id} hidden ref={(node) => { if (node) markers.current.set(pin.id, node); else markers.current.delete(pin.id); }} type="button" aria-label={storyStatus(pin) === "approved" ? pin.title : pin.title + " (unverified)"} title={pin.title} onClick={() => stories.onOpen(pin.id)} className={"absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-sm font-bold shadow " + (storyStatus(pin) === "approved" ? "border-white bg-gold-soft text-night" : "border-dashed border-gold-soft bg-night/80 text-gold-pale")}>♪</button>)}

      <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/60 px-3 py-2 text-sm text-white shadow-lg">
        {loading && loadMs === null && !error ? (
          <span>Loading 3D scene…</span>
        ) : error ? (
          <span className="text-red-300">{error}</span>
        ) : (
          <span>Loaded in {Math.round(loadMs ?? 0)} ms</span>
        )}
      </div>
    </div>
  );
}
