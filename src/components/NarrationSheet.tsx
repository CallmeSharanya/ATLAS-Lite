"use client";

import { useEffect, useState } from "react";
import type { ClaimLabel, Source } from "@/lib/narration";
import type { NarrationWithAudio } from "@/lib/content";

const LABELS: Record<ClaimLabel, { text: string; className: string }> = {
  documented: { text: "Documented", className: "bg-[#e3f1e8] text-[#1f5c4d]" },
  oral_tradition: { text: "Oral tradition", className: "bg-[#fbeedd] text-[#8a4d16]" },
  unverified: { text: "Unverified", className: "bg-[#eceff1] text-[#4b5560]" },
};

const LANGUAGE_NAMES: Record<string, string> = { en: "English", hi: "हिन्दी", kn: "ಕನ್ನಡ" };

/**
 * Plays audio through a blob URL so it also works from the offline cache
 * (service workers and audio Range requests do not mix well).
 */
function useAudioSource(audioUrl: string | undefined): string | undefined {
  const [source, setSource] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!audioUrl) {
      setSource(undefined);
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    fetch(audioUrl)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error("audio"))))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSource(audioUrl);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [audioUrl]);
  return source;
}

/** Bottom sheet with audio, labelled claims, their sources and the reviewer. */
export function NarrationSheet({
  title,
  narrations,
  sources,
  onClose,
}: {
  title: string;
  narrations: NarrationWithAudio[];
  sources: Source[];
  onClose: () => void;
}) {
  const [language, setLanguage] = useState(narrations[0]?.language ?? "en");
  const narration = narrations.find((item) => item.language === language) ?? narrations[0];
  const audioSource = useAudioSource(narration?.audio_url);
  const sourceById = new Map(sources.map((source) => [source.id, source]));

  return (
    <div
      role="dialog"
      aria-label={title}
      className="absolute inset-x-0 bottom-0 z-20 max-h-[65%] overflow-y-auto rounded-t-3xl bg-white p-5 text-[#17211b] shadow-[0_-12px_40px_rgba(0,0,0,0.3)] sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[26rem] sm:rounded-3xl"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 min-w-11 rounded-full bg-[#edf2ee] text-lg font-bold text-[#375247]"
          aria-label="Close"
        >
          ×
        </button>
      </div>

      {!narration ? (
        <p className="mt-4 text-sm text-[#5f7167]">No reviewed narration for this spot yet.</p>
      ) : (
        <>
          {narrations.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {narrations.map((item) => (
                <button
                  key={item.language}
                  type="button"
                  onClick={() => setLanguage(item.language)}
                  className={`min-h-10 rounded-full px-4 text-sm font-bold ${
                    item.language === narration.language ? "bg-[#1f5c4d] text-white" : "bg-[#edf2ee] text-[#375247]"
                  }`}
                >
                  {LANGUAGE_NAMES[item.language] ?? item.language}
                </button>
              ))}
            </div>
          )}

          {audioSource && (
            <audio key={audioSource} controls src={audioSource} className="mt-4 w-full">
              Your browser cannot play this audio. The full text is below.
            </audio>
          )}

          {/* The transcript is always visible (it doubles as subtitles). */}
          <ul className="mt-4 space-y-4">
            {narration.claims.map((claim, index) => {
              const badge = LABELS[claim.label] ?? LABELS.unverified;
              return (
                <li key={index} className="rounded-2xl border border-[#e3e9e4] p-4">
                  <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${badge.className}`}>
                    {badge.text}
                  </span>
                  <p className="mt-2 leading-7">{claim.text}</p>
                  {claim.source_ids.length > 0 && (
                    <p className="mt-2 text-sm text-[#5f7167]">
                      Source:{" "}
                      {claim.source_ids
                        .map((id) => sourceById.get(id)?.title ?? id)
                        .join("; ")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-sm font-semibold text-[#5f7167]">Reviewed by {narration.reviewer}</p>
        </>
      )}
    </div>
  );
}
