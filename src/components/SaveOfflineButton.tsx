"use client";

import { useState } from "react";
import type { PlacePackage } from "@/lib/content";
import { offlineUrls, saveOffline } from "@/lib/offline";

/** "Save for offline": caches the page, package, every rung and every audio file. */
export function SaveOfflineButton({ placeId, pkg }: { placeId: string; pkg: PlacePackage }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [message, setMessage] = useState("");

  async function save() {
    setState("saving");
    setMessage("");
    try {
      const failed = await saveOffline(offlineUrls(placeId, pkg), setProgress);
      if (failed.length) {
        setState("error");
        setMessage(`${failed.length} file(s) could not be saved. Check your connection and try again.`);
      } else {
        setState("saved");
      }
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "Could not save for offline.");
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={save}
        disabled={state === "saving"}
        className="min-h-11 rounded-full bg-white px-4 text-sm font-bold text-[#1f5c4d] shadow-lg disabled:opacity-70"
      >
        {state === "saving"
          ? `Saving… ${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%`
          : state === "saved"
            ? "Saved for offline ✓"
            : "Save for offline"}
      </button>
      {message && (
        <span className="max-w-60 rounded-lg bg-black/70 px-3 py-1 text-right text-xs text-white">{message}</span>
      )}
    </div>
  );
}
