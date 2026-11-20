/**
 * Browser-side helpers for offline mode (SPEC Phase 10).
 */

import type { PlacePackage } from "./content";

/** localStorage key for the last package JSON of a place. */
export function packageStorageKey(id: string): string {
  return `atlasPackage:${id}`;
}

/** Every URL a saved place needs: the app's own files, the package, rungs and audio. */
export function offlineUrls(placeId: string, pkg: PlacePackage): string[] {
  const origin = window.location.origin;
  const appFiles = performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((name) => name.startsWith(origin) && !name.includes("/api/") && !name.includes("webpack-hmr"));
  return [
    window.location.href.split("#")[0],
    `${origin}/api/places/${placeId}/package`,
    ...appFiles,
    ...pkg.manifest.rungs.map((rung) => rung.url ?? "").filter(Boolean),
    ...pkg.narrations.map((narration) => narration.audio_url ?? "").filter(Boolean),
  ];
}

export type SaveProgress = { done: number; total: number };

/** Ask the service worker to cache the URLs. Resolves with the URLs that failed. */
export async function saveOffline(
  urls: string[],
  onProgress: (progress: SaveProgress) => void
): Promise<string[]> {
  if (!("serviceWorker" in navigator)) throw new Error("This browser cannot save places offline.");
  const registration = await navigator.serviceWorker.ready;
  const worker = navigator.serviceWorker.controller ?? registration.active;
  if (!worker) throw new Error("Offline support is still starting. Try again in a moment.");

  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => {
      const data = event.data as { type: string; done?: number; total: number; failed?: string[] };
      if (data.type === "save-progress") onProgress({ done: data.done ?? 0, total: data.total });
      if (data.type === "save-done") resolve(data.failed ?? []);
    };
    worker.postMessage({ type: "save-offline", urls }, [channel.port2]);
  });
}
