"use client";

import { useEffect, useRef, useState } from "react";

const ZERO_ORIENTATION: [number, number, number] = [0, 0, 0];

export type SplatViewerProps = {
  /** Direct URL of a single .sog file. */
  url: string;
  /** Rotation applied to the splat entity, in degrees. */
  orientation_euler_deg?: [number, number, number];
  className?: string;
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
 * Client-only PlayCanvas viewer for one .sog file.
 * It fills its container, loads the splat, frames it with the camera and
 * enables orbit, pan and zoom with mouse and touch.
 */
export default function SplatViewer({
  url,
  orientation_euler_deg = ZERO_ORIENTATION,
  className,
}: SplatViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadMs, setLoadMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [rotX, rotY, rotZ] = orientation_euler_deg;

  useEffect(() => {
    let disposed = false;
    let app: import("playcanvas").Application | null = null;
    let asset: import("playcanvas").Asset | null = null;
    let onResize: (() => void) | null = null;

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
        app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
        app.setCanvasResolution(pc.RESOLUTION_AUTO);

        onResize = () => {
          app?.resizeCanvas();
        };
        window.addEventListener("resize", onResize);

        const camera = new pc.Entity("camera");
        camera.addComponent("camera", {
          clearColor: new pc.Color(0.05, 0.06, 0.08),
          farClip: 100000,
        });
        camera.setPosition(0, 0, 5);
        app.root.addChild(camera);
        app.start();

        const currentApp = app;
        const splatAsset = new pc.Asset("splat", "gsplat", {
          url,
          filename: fileNameFromUrl(url),
        });
        asset = splatAsset;
        currentApp.assets.add(splatAsset);

        const started = performance.now();

        splatAsset.once("load", () => {
          if (disposed || !currentApp) return;

          const entity = new pc.Entity("splat");
          entity.addComponent("gsplat", { asset: splatAsset });
          entity.setLocalEulerAngles(rotX, rotY, rotZ);
          currentApp.root.addChild(entity);

          // Frame the splat using its bounding box so scans of any size are visible.
          const resource = splatAsset.resource as
            | { aabb?: import("playcanvas").BoundingBox }
            | undefined;
          const aabb = resource?.aabb;
          let radius = 3;
          const center = new pc.Vec3(0, 0, 0);
          if (aabb) {
            const r = aabb.halfExtents.length();
            if (Number.isFinite(r) && r > 0) radius = r;
            center.copy(aabb.center);
          }

          const worldCenter = new pc.Vec3();
          entity.getWorldTransform().transformPoint(center, worldCenter);

          const distance = radius * 2.6;
          camera.setPosition(
            worldCenter.x,
            worldCenter.y + radius * 0.15,
            worldCenter.z + distance
          );
          camera.lookAt(worldCenter);

          camera.addComponent("script");
          camera.script?.create(CameraControls, {
            properties: {
              focusPoint: worldCenter.clone(),
              enableFly: false,
              enablePan: true,
            },
          });

          setLoadMs(performance.now() - started);
          setLoading(false);
        });

        splatAsset.once("error", (err) => {
          if (disposed) return;
          setLoading(false);
          setError(
            typeof err === "string"
              ? err
              : "Could not load the .sog file. Check the URL and CORS."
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
      if (onResize) window.removeEventListener("resize", onResize);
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
  }, [url, rotX, rotY, rotZ]);

  return (
    <div className={`relative h-full w-full overflow-hidden bg-slate-900 ${className ?? ""}`}>
      <canvas ref={canvasRef} className="block h-full w-full touch-none" />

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
