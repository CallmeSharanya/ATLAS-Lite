"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import SplatViewer from "@/components/SplatViewer";

const DEFAULT_URL = "https://developer.playcanvas.com/assets/toy-cat.sog";

function parseRotation(value: string | null): [number, number, number] {
  if (!value) return [0, 0, 0];
  const parts = value.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
    return [0, 0, 0];
  }
  return [parts[0], parts[1], parts[2]];
}

function DemoViewer() {
  const searchParams = useSearchParams();
  const url = searchParams.get("url") || DEFAULT_URL;

  return (
    <main className="fixed inset-0">
      <SplatViewer
        url={url}
        orientation_euler_deg={parseRotation(searchParams.get("rotation"))}
        debug={searchParams.get("debug") === "1"}
        metricsLabel="demo"
      />
    </main>
  );
}

export default function DemoPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen w-full items-center justify-center bg-slate-900 text-white">
          Loading viewer…
        </div>
      }
    >
      <DemoViewer />
    </Suspense>
  );
}
